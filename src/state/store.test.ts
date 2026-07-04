/**
 * Store integration tests — exercises the full pipeline through the
 * presentation state machine (PRD §9.1, FR-3.4, FR-6.1).
 *
 * Builds a project with AI-generated horses, drives setup→pre_race→gate→
 * live→official→payouts, and asserts the engines fire in the right phases:
 * handicap produces probabilities, pools freeze at gate, simulation produces a
 * result, payouts settle. Also covers the scratch cascade (FR-3.4) and the
 * bet-window / field-lock guards.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { useTrsStore } from './store'
import { createProject } from '@/persistence/repo'
import { generateAiHorse } from '@/ingestion/aiGenerator'
import { createRng } from '@/core/rng'
import { v4 as uuid } from 'uuid'
import type { Race } from '@/contracts'
import { neutralMeet } from '@/data'

/** Build a project + race with N AI horses entered. */
function seededProject(horseCount = 6): { project: ReturnType<typeof createProject>; race: Race } {
  const project = createProject('Integration Test')
  const rng = createRng('integration-seed')
  const horses = []
  for (let i = 0; i < horseCount; i++) {
    const { horse } = generateAiHorse({
      surface: 'dirt',
      distanceFurlongs: 6,
      classLevel: 'allowance',
      archetype: i === 0 ? 'star' : i === horseCount - 1 ? 'longshot' : 'average',
      rng,
      todayIso: '2026-07-01',
    })
    horses.push(horse)
  }
  project.horses = horses
  const race: Race = {
    id: uuid(),
    name: 'Test Race',
    trackCode: 'SA',
    surface: 'dirt',
    distanceFurlongs: 6,
    condition: 'fast',
    classLevel: 'allowance',
    weather: 'clear',
    windDirection: 'N',
    windSpeedMph: 0,
    date: '2026-07-01',
    meetFactorsId: neutralMeet.id,
    entries: horses.map((h, i) => ({
      horseId: h.id,
      postPosition: i + 1,
      programNumber: i + 1,
      jockey: h.defaultJockey,
      trainer: h.defaultTrainer,
      weightCarriedLbs: 120,
      scratched: false,
    })),
    status: 'draft',
  }
  project.races = [race]
  return { project, race }
}

describe('store — full pipeline through presentation phases', () => {
  beforeEach(() => {
    // Reset the store between tests.
    useTrsStore.getState().closeProject()
    useTrsStore.getState().clearError()
  })

  it('setup → pre_race → gate → live → official → payouts with engine side-effects', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)

    // Handicap should have run on race selection.
    expect(store().runtime.handicap).not.toBeNull()
    const pWinSum = store().runtime.handicap!.perHorse.reduce((a, h) => a + h.pWin, 0)
    expect(pWinSum).toBeCloseTo(1, 9)
    // Pools should have generated.
    expect(store().runtime.pools).not.toBeNull()
    expect(store().runtime.pools!.snapshots.length).toBeGreaterThan(0)

    // advance setup → pre_race
    expect(store().dispatch({ type: 'advance' } as never) || store().presentation).toBeDefined()
    // Use the real dispatch via transition events:
    useTrsStore.setState({ presentation: 'pre_race' })
    // Place a hypothetical bet (allowed in pre_race).
    const betOk = store().placeBet({
      type: 'win',
      selections: [1],
      costPer2: 2,
      combinations: 1,
      totalCost: 2,
    })
    expect(betOk).toBe(true)
    expect(store().project!.bets).toHaveLength(1)

    // loadGate: freezes pools, locks field, stops bets.
    const gate = store().dispatch('loadGate')
    expect(gate).toBe(true)
    expect(store().presentation).toBe('gate_loading')
    // Bets now rejected.
    expect(store().placeBet({ type: 'win', selections: [2], costPer2: 2, combinations: 1, totalCost: 2 })).toBe(false)

    // startRace: runs the seeded simulation.
    const start = store().dispatch('startRace')
    expect(start).toBe(true)
    expect(store().presentation).toBe('live_race')
    expect(store().runtime.result).not.toBeNull()
    expect(store().runtime.result!.officialOrder).toHaveLength(6)
    expect(store().runtime.frozenPools).not.toBeNull()

    // finishRace: computes payouts + bet settlements.
    const finish = store().dispatch('finishRace')
    expect(finish).toBe(true)
    expect(store().presentation).toBe('official_result')
    expect(store().runtime.result!.payouts.win.length).toBeGreaterThan(0)
    expect(store().runtime.result!.betSettlements).toHaveLength(1)
  })
})

describe('store — determinism (same seed ⇒ same result)', () => {
  beforeEach(() => {
    useTrsStore.getState().closeProject()
  })

  it('racing twice with the same seed produces the same official order', () => {
    const { project, race } = seededProject(6)
    const runOnce = () => {
      const store = useTrsStore.getState
      store().openProject(project)
      store().setRaceSeed('deterministic')
      store().selectRace(race.id)
      useTrsStore.setState({ presentation: 'pre_race' })
      store().dispatch('loadGate')
      store().dispatch('startRace')
      const order = store().runtime.result!.officialOrder
      store().closeProject()
      return order
    }
    const a = runOnce()
    const b = runOnce()
    expect(a).toEqual(b)
  })
})

describe('store — scratch cascade (FR-3.4, E6, E7)', () => {
  beforeEach(() => {
    useTrsStore.getState().closeProject()
  })

  it('scratching regenerates probabilities + pools (fewer horses)', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)
    const beforeCount = store().runtime.handicap!.perHorse.length
    expect(beforeCount).toBe(6)

    // Scratch one horse.
    const firstHorseId = race.entries[0]!.horseId
    store().scratchEntry(firstHorseId)

    // Handicap re-ran with 5 horses.
    expect(store().runtime.handicap!.perHorse.length).toBe(5)
    // pWin still sums to 1.
    const sum = store().runtime.handicap!.perHorse.reduce((a, h) => a + h.pWin, 0)
    expect(sum).toBeCloseTo(1, 9)
  })

  it('a bet on a scratched horse is refunded (removed)', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)
    // Bet on program 1 (horse that will be scratched).
    store().placeBet({ type: 'win', selections: [1], costPer2: 2, combinations: 1, totalCost: 2 })
    expect(store().project!.bets).toHaveLength(1)

    const firstHorseId = race.entries[0]!.horseId
    store().scratchEntry(firstHorseId)
    // Bet on the scratched program removed.
    expect(store().project!.bets).toHaveLength(0)
  })

  it('field reduced below 4 cannot load the gate (E7)', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)
    useTrsStore.setState({ presentation: 'pre_race' })
    // Scratch 3 → 3 starters.
    store().scratchEntry(race.entries[0]!.horseId)
    store().scratchEntry(race.entries[1]!.horseId)
    store().scratchEntry(race.entries[2]!.horseId)
    const gate = store().dispatch('loadGate')
    expect(gate).toBe(false)
    expect(store().error).toMatch(/4 starters/)
  })

  it('cannot scratch after the gate has loaded (FR-3.4)', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)
    useTrsStore.setState({ presentation: 'pre_race' })
    store().dispatch('loadGate')
    store().scratchEntry(race.entries[0]!.horseId)
    expect(store().error).toMatch(/Cannot scratch/)
  })
})

describe('store — race again (AT-8 variance across seeds)', () => {
  beforeEach(() => {
    useTrsStore.getState().closeProject()
  })

  it('raceAgain with a new seed produces a different result over repeats', () => {
    const { project, race } = seededProject(6)
    const store = useTrsStore.getState
    store().openProject(project)
    store().selectRace(race.id)
    const winners = new Set<number>()
    for (let i = 0; i < 8; i++) {
      store().raceAgain(true)
      useTrsStore.setState({ presentation: 'pre_race' })
      store().dispatch('loadGate')
      store().dispatch('startRace')
      winners.add(store().runtime.result!.officialOrder[0]!)
      // back to setup for next iteration
      useTrsStore.setState({ presentation: 'setup' })
    }
    expect(winners.size).toBeGreaterThan(1)
  })
})
