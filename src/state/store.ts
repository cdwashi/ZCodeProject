/**
 * TRS application store (Zustand) — orchestration seam (PRD §9.1, FR-3.4, FR-6.1).
 *
 * Holds the active project, current race, handicapping output, frozen pools,
 * the latest race result, and the presentation phase. Exposes actions that:
 *  - drive the presentation state machine (advance, loadGate, startRace, …),
 *  - call the engines (handicap, generatePools, simulate, settlePayouts),
 *  - handle scratches (re-handicap + re-pool + bet refund cascade, FR-3.4),
 *  - place/refund hypothetical bets,
 *  - persist changes to IndexedDB (Phase 5 wires auto-save).
 *
 * The store is the single source of truth the UI (Phase 4) subscribes to.
 */

import { create } from 'zustand'
import { v4 as uuid } from 'uuid'
import type {
  Bet,
  CurrentMeetFactors,
  HandicapOutput,
  PoolSettings,
  Project,
  Race,
  RaceResult,
  SimEntrant,
  FrozenPools,
  PoolsOutput,
} from '@/contracts'
import type { PresentationState, TroubleFlag } from '@/contracts/enums'
import { neutralMeet } from '@/data'
import { poolSettingsSchema } from '@/contracts/schemas'
import { handicap } from '@/handicapping/handicap'
import { mapAbilities } from '@/simulation/abilities'
import { simulate } from '@/simulation/simulate'
import { generatePools, settlePayouts } from '@/parimutuel'
import { generateSeed } from '@/core/rng'
import {
  transition,
  canBet,
  isFieldLocked,
  type TransitionEvent,
} from './presentationMachine'

export interface RaceRuntime {
  raceId: string | null
  handicap: HandicapOutput | null
  pools: PoolsOutput | null
  frozenPools: FrozenPools | null
  marketSeed: string
  raceSeed: string
  result: RaceResult | null
  replayMode: boolean
}

export interface TrsState {
  // ── state ──────────────────────────────────────────────────────────────
  project: Project | null
  presentation: PresentationState
  runtime: RaceRuntime
  /** Pending error message for the UI (NFR-5). */
  error: string | null

  // ── project actions ────────────────────────────────────────────────────
  openProject: (project: Project) => void
  closeProject: () => void
  setPoolSettings: (settings: PoolSettings) => void

  // ── race actions ───────────────────────────────────────────────────────
  selectRace: (raceId: string) => void
  setRace: (race: Race) => void
  addEntry: (horseId: string, jockey: string, trainer: string, weightCarriedLbs: number) => boolean
  scratchEntry: (horseId: string) => void
  placeBet: (bet: Omit<Bet, 'id'>) => boolean
  removeBet: (betId: string) => void

  // ── presentation actions ───────────────────────────────────────────────
  dispatch: (event: TransitionEvent) => boolean
  newRaceSeed: () => void
  setRaceSeed: (seed: string) => void
  raceAgain: (newSeed: boolean) => void
  clearError: () => void

  // ── internal engine calls ──────────────────────────────────────────────
  activeRace: () => Race | null
  activeMeet: () => CurrentMeetFactors
  refreshHandicap: () => void
  refreshPools: () => void
  runSimulation: () => void
  computePayouts: () => void
}

/** Count non-scratched starters in a race (FR-3.4, E7). */
function starterCount(race: Race | null): number {
  return race ? race.entries.filter((e) => !e.scratched).length : 0
}

/** Build a pWin map keyed by program number from a handicap output. */
function pWinMap(h: HandicapOutput | null): Record<number, number> {
  if (!h) return {}
  const out: Record<number, number> = {}
  for (const horse of h.perHorse) out[horse.programNumber] = horse.pWin
  return out
}

/** Are pools frozen for this presentation phase (FR-6.1)? */
function arePoolsFrozen(phase: PresentationState): boolean {
  return (
    phase === 'gate_loading' ||
    phase === 'live_race' ||
    phase === 'official_result' ||
    phase === 'post_race_payouts' ||
    phase === 'replay_available'
  )
}

function freshRuntime(): RaceRuntime {
  return {
    raceId: null,
    handicap: null,
    pools: null,
    frozenPools: null,
    marketSeed: generateSeed(),
    raceSeed: generateSeed(),
    result: null,
    replayMode: false,
  }
}

export const useTrsStore = create<TrsState>((set, get) => ({
  project: null,
  presentation: 'setup',
  runtime: freshRuntime(),
  error: null,

  // ── project actions ────────────────────────────────────────────────────
  openProject: (project) =>
    set({ project, presentation: 'setup', runtime: freshRuntime(), error: null }),

  closeProject: () =>
    set({ project: null, presentation: 'setup', runtime: freshRuntime() }),

  setPoolSettings: (settings) => {
    const p = get().project
    if (!p) return
    set({ project: { ...p, poolSettings: settings } })
    get().refreshPools()
  },

  // ── race actions ───────────────────────────────────────────────────────
  selectRace: (raceId) => {
    const p = get().project
    if (!p) return
    set({
      runtime: { ...get().runtime, raceId, result: null, replayMode: false },
      presentation: 'setup',
    })
    get().refreshHandicap()
  },

  setRace: (race) => {
    const p = get().project
    if (!p) return
    const idx = p.races.findIndex((r) => r.id === race.id)
    const races = idx >= 0 ? p.races.map((r) => (r.id === race.id ? race : r)) : [...p.races, race]
    set({ project: { ...p, races } })
    if (get().runtime.raceId === race.id) get().refreshHandicap()
  },

  addEntry: (horseId, jockey, trainer, weightCarriedLbs) => {
    const p = get().project
    const raceId = get().runtime.raceId
    if (!p || !raceId) return false
    if (isFieldLocked(get().presentation)) {
      set({ error: 'Cannot add entries after the field is locked.' })
      return false
    }
    const race = p.races.find((r) => r.id === raceId)
    if (!race) return false
    if (race.entries.length >= 8) {
      set({ error: 'Field is full (max 8 entrants).' })
      return false
    }
    const takenPosts = new Set(race.entries.map((e) => e.postPosition))
    const postPosition = [1, 2, 3, 4, 5, 6, 7, 8].find((pp) => !takenPosts.has(pp))!
    const programNumber = race.entries.length + 1
    const entry = { horseId, postPosition, programNumber, jockey, trainer, weightCarriedLbs, scratched: false }
    get().setRace({ ...race, entries: [...race.entries, entry] })
    return true
  },

  scratchEntry: (horseId) => {
    const p = get().project
    const raceId = get().runtime.raceId
    if (!p || !raceId) return
    if (isFieldLocked(get().presentation)) {
      set({ error: 'Cannot scratch after the gate has loaded (FR-3.4).' })
      return
    }
    const race = p.races.find((r) => r.id === raceId)
    if (!race) return
    // Mark scratched; post positions of remaining horses do NOT change (FR-3.4).
    const updatedRace = {
      ...race,
      entries: race.entries.map((e) => (e.horseId === horseId ? { ...e, scratched: true } : e)),
    }
    get().setRace(updatedRace)
    // Refund bets touching the scratched horse (E6): remove them and log.
    const scratchedProgram = race.entries.find((e) => e.horseId === horseId)?.programNumber
    if (scratchedProgram !== undefined) {
      const remaining = p.bets.filter((b) => !b.selections.includes(scratchedProgram))
      const removed = p.bets.length - remaining.length
      if (removed > 0) {
        set({ project: { ...p, bets: remaining } })
      }
    }
    // Cascade: re-handicap + re-pool (FR-3.4).
    get().refreshHandicap()
  },

  placeBet: (bet) => {
    if (!canBet(get().presentation)) {
      set({ error: 'Bets are only accepted in setup and pre_race (§9.1).' })
      return false
    }
    const p = get().project
    if (!p) return false
    const fullBet: Bet = { ...bet, id: uuid() }
    set({ project: { ...p, bets: [...p.bets, fullBet] } })
    get().refreshPools()
    return true
  },

  removeBet: (betId) => {
    const p = get().project
    if (!p) return
    set({ project: { ...p, bets: p.bets.filter((b) => b.id !== betId) } })
    get().refreshPools()
  },

  // ── presentation actions ───────────────────────────────────────────────
  dispatch: (event) => {
    const current = get().presentation
    const starters = starterCount(get().activeRace())
    const result = transition(current, event, starters)
    if (!result.ok) {
      set({ error: result.reason ?? 'Transition rejected.' })
      return false
    }
    const effects = new Set(result.effects)
    const rt = { ...get().runtime }
    if (effects.has('enterReplayMode')) rt.replayMode = true
    if (result.nextPhase === 'setup') rt.replayMode = false
    set({
      presentation: result.nextPhase ?? current,
      runtime: rt,
    })
    if (effects.has('runSimulation')) get().runSimulation()
    if (effects.has('computePayouts')) get().computePayouts()
    return true
  },

  newRaceSeed: () => set({ runtime: { ...get().runtime, raceSeed: generateSeed() } }),
  setRaceSeed: (seed) => set({ runtime: { ...get().runtime, raceSeed: seed } }),

  raceAgain: (newSeed) => {
    if (newSeed) get().newRaceSeed()
    set({
      presentation: 'setup',
      runtime: { ...get().runtime, result: null, replayMode: false },
    })
    get().refreshHandicap()
  },

  clearError: () => set({ error: null }),

  // ── internal engine calls ──────────────────────────────────────────────
  activeRace: () => {
    const p = get().project
    const id = get().runtime.raceId
    if (!p || !id) return null
    return p.races.find((r) => r.id === id) ?? null
  },

  activeMeet: () => {
    const p = get().project
    const race = get().activeRace()
    if (!p || !race) return neutralMeet
    return p.meetFactors.find((m) => m.id === race.meetFactorsId) ?? neutralMeet
  },

  refreshHandicap: () => {
    const p = get().project
    const race = get().activeRace()
    if (!p || !race) return
    const meet = get().activeMeet()
    const active = race.entries.filter((e) => !e.scratched)
    if (active.length === 0) {
      set({ runtime: { ...get().runtime, handicap: null } })
      return
    }
    const entrants = active.map((entry) => {
      const horse = p.horses.find((h) => h.id === entry.horseId)!
      return { horse, entry, performances: horse.pastPerformances }
    })
    const output = handicap({ race, meet, entrants })
    set({ runtime: { ...get().runtime, handicap: output } })
    get().refreshPools()
  },

  refreshPools: () => {
    const p = get().project
    const race = get().activeRace()
    const h = get().runtime.handicap
    if (!p || !race || !h) return
    if (arePoolsFrozen(get().presentation)) return
    const fieldPrograms = race.entries.filter((e) => !e.scratched).map((e) => e.programNumber)
    const pools = generatePools({
      pWin: pWinMap(h),
      settings: p.poolSettings,
      fieldPrograms,
      marketSeed: get().runtime.marketSeed,
      userBets: p.bets,
    })
    set({ runtime: { ...get().runtime, pools, frozenPools: null } })
  },

  runSimulation: () => {
    const p = get().project
    const race = get().activeRace()
    const meet = get().activeMeet()
    const h = get().runtime.handicap
    if (!p || !race || !h) return
    const active = race.entries.filter((e) => !e.scratched)
    const entrants: SimEntrant[] = active.map((entry) => {
      const horse = p.horses.find((hh) => hh.id === entry.horseId)!
      const hc = h.perHorse.find((x) => x.programNumber === entry.programNumber)!
      const ability = mapAbilities({
        race,
        meet,
        entry,
        horse,
        handicap: hc,
        performances: horse.pastPerformances,
      })
      return {
        entry,
        horse,
        ability,
        priorTroubleFlags: aggregateTrouble(horse.pastPerformances),
      }
    })
    const result = simulate({ race, meet, entrants, seed: get().runtime.raceSeed })
    const frozenPools = get().runtime.pools?.frozen ?? null
    set({ runtime: { ...get().runtime, result, frozenPools } })
  },

  computePayouts: () => {
    const p = get().project
    const result = get().runtime.result
    const frozen = get().runtime.frozenPools
    if (!p || !result || !frozen) return
    const settled = settlePayouts({
      frozen,
      settings: p.poolSettings,
      officialOrder: result.officialOrder,
      userBets: p.bets,
    })
    const merged: RaceResult = {
      ...result,
      payouts: settled.payouts,
      betSettlements: settled.settlements,
    }
    set({ runtime: { ...get().runtime, result: merged } })
  },
}))

/** Aggregate trouble flags across a horse's performances (§7.4 likelihood input). */
function aggregateTrouble(pps: { troubleFlags: readonly string[] }[]): TroubleFlag[] {
  const seen = new Set<string>()
  for (const pp of pps) for (const f of pp.troubleFlags) seen.add(f)
  return [...seen] as TroubleFlag[]
}

// Default pool settings helper for callers that build a fresh project.
export function defaultPoolSettings(): PoolSettings {
  return poolSettingsSchema.parse({})
}
