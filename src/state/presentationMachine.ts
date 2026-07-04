/**
 * TRS presentation state machine (PRD §9.1, AT-13).
 *
 * Seven one-directional states per running:
 *   setup → pre_race → gate_loading → live_race → official_result
 *         → post_race_payouts → replay_available
 *
 * Rules baked into the transition guards:
 *  - Bets are accepted ONLY in setup and pre_race (§9.1).
 *  - Pools FREEZE on entry to gate_loading (FR-6.1).
 *  - Entries lock when the race starts (gate_loading).
 *  - Replay re-enters live_race in replay mode (one-directional otherwise).
 *  - A field reduced below 4 starters by scratches is blocked from starting (E7).
 *
 * Pure: no I/O, no engine calls — just transition validity + effects list.
 * The Zustand store (store.ts) dispatches the effects.
 */

import type { PresentationState } from '@/contracts/enums'

export type RacePhase = PresentationState

/** Whether a bet may be placed in the current phase (§9.1). */
export function canBet(phase: RacePhase): boolean {
  return phase === 'setup' || phase === 'pre_race'
}

/** Whether the field is locked (no entry/scratch changes) in this phase. */
export function isFieldLocked(phase: RacePhase): boolean {
  return (
    phase === 'gate_loading' ||
    phase === 'live_race' ||
    phase === 'official_result' ||
    phase === 'post_race_payouts' ||
    phase === 'replay_available'
  )
}

/** Whether pools are frozen (no regeneration) in this phase (FR-6.1). */
export function arePoolsFrozen(phase: RacePhase): boolean {
  return (
    phase === 'gate_loading' ||
    phase === 'live_race' ||
    phase === 'official_result' ||
    phase === 'post_race_payouts' ||
    phase === 'replay_available'
  )
}

/** Valid forward transitions per §9.1 (replay re-enters live_race). */
const FORWARD: Record<RacePhase, RacePhase | null> = {
  setup: 'pre_race',
  pre_race: 'gate_loading',
  gate_loading: 'live_race',
  live_race: 'official_result',
  official_result: 'post_race_payouts',
  post_race_payouts: 'replay_available',
  replay_available: 'live_race', // replay re-enters live_race in replay mode
}

export type TransitionEvent =
  | 'advance' // setup→pre_race→gate_loading→... natural forward step
  | 'loadGate' // pre_race→gate_loading (freeze pools, lock entries)
  | 'startRace' // gate_loading→live_race
  | 'finishRace' // live_race→official_result
  | 'showPayouts' // official_result→post_race_payouts
  | 'enableReplay' // post_race_payouts→replay_available
  | 'replay' // replay_available→live_race (replay mode)
  | 'reset' // any→setup (new race / scratch-edit)

export interface TransitionResult {
  ok: boolean
  nextPhase?: RacePhase
  /** Effects the store must dispatch (freeze pools, lock entries, etc.). */
  effects: string[]
  /** Reason if rejected. */
  reason?: string
}

/**
 * Compute the next phase for an event, with guards (PRD §9.1).
 * Pure — does not mutate anything; the store applies `effects`.
 *
 * `starters` is the current (post-scratch) starter count; required for the
 * loadGate/startRace guards (E7: block if < 4).
 */
export function transition(
  current: RacePhase,
  event: TransitionEvent,
  starters?: number,
): TransitionResult {
  // reset is allowed from any phase (back to setup for a fresh race).
  if (event === 'reset') {
    return { ok: true, nextPhase: 'setup', effects: ['unlockEntries', 'unfreezePools'] }
  }

  // loadGate: pre_race → gate_loading. Guard: ≥ 4 starters (E7).
  if (event === 'loadGate') {
    if (current !== 'pre_race') {
      return { ok: false, effects: [], reason: `loadGate only allowed in pre_race (currently ${current})` }
    }
    if (starters !== undefined && starters < 4) {
      return { ok: false, effects: [], reason: 'Race blocked: fewer than 4 starters after scratches (E7)' }
    }
    return {
      ok: true,
      nextPhase: 'gate_loading',
      effects: ['freezePools', 'lockEntries', 'stopAcceptingBets'],
    }
  }

  // Named events map to forward transitions.
  const namedToEvent: Partial<Record<TransitionEvent, TransitionEvent>> = {
    advance: 'advance',
    startRace: 'advance',
    finishRace: 'advance',
    showPayouts: 'advance',
    enableReplay: 'advance',
    replay: 'replay',
  }
  const resolved = namedToEvent[event]
  if (!resolved) {
    return { ok: false, effects: [], reason: `Unknown event: ${event}` }
  }

  if (resolved === 'replay') {
    if (current !== 'replay_available') {
      return { ok: false, effects: [], reason: `replay only allowed from replay_available (currently ${current})` }
    }
    return { ok: true, nextPhase: 'live_race', effects: ['enterReplayMode'] }
  }

  // Generic forward advance.
  const next = FORWARD[current]
  if (!next) {
    return { ok: false, effects: [], reason: `No forward transition from ${current}` }
  }
  const effects: string[] = []
  if (current === 'pre_race' && next === 'gate_loading') {
    if (starters !== undefined && starters < 4) {
      return { ok: false, effects: [], reason: 'Race blocked: fewer than 4 starters (E7)' }
    }
    effects.push('freezePools', 'lockEntries', 'stopAcceptingBets')
  } else if (current === 'gate_loading' && next === 'live_race') {
    effects.push('runSimulation')
  } else if (current === 'live_race' && next === 'official_result') {
    effects.push('computePayouts')
  }
  return { ok: true, nextPhase: next, effects }
}

/** All seven states, in canonical order (§9.1). */
export const STATE_ORDER: readonly RacePhase[] = [
  'setup',
  'pre_race',
  'gate_loading',
  'live_race',
  'official_result',
  'post_race_payouts',
  'replay_available',
] as const

/** Whether `phase` is reachable forward from `from` in the canonical order. */
export function isForwardReachable(from: RacePhase, phase: RacePhase): boolean {
  const fromIdx = STATE_ORDER.indexOf(from)
  const phaseIdx = STATE_ORDER.indexOf(phase)
  return phaseIdx >= 0 && phaseIdx > fromIdx
}
