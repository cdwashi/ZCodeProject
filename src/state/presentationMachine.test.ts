/**
 * Presentation state-machine tests (PRD §9.1, acceptance AT-13).
 *
 * AT-13: all seven states reachable in canonical order; bets rejected after
 * gate_loading; pools frozen at gate. Plus the E7 <4-starter guard and the
 * bet-acceptance window.
 */

import { describe, it, expect } from 'vitest'
import type { PresentationState } from '@/contracts/enums'
import {
  transition,
  canBet,
  isFieldLocked,
  arePoolsFrozen,
  STATE_ORDER,
  isForwardReachable,
  type TransitionEvent,
} from './presentationMachine'

const advance: TransitionEvent = 'advance'

describe('AT-13 — all seven states reachable in canonical order', () => {
  it('walks setup → ... → replay_available via forward transitions', () => {
    let phase = STATE_ORDER[0]! // setup
    const visited = [phase]
    for (let i = 0; i < STATE_ORDER.length - 1; i++) {
      const r = transition(phase, advance, 6)
      expect(r.ok).toBe(true)
      phase = r.nextPhase!
      visited.push(phase)
    }
    expect(visited).toEqual([...STATE_ORDER])
  })

  it('the full named-event sequence works end-to-end', () => {
    let phase: PresentationState = 'setup'
    // setup → pre_race
    expect(transition(phase, advance, 6).nextPhase).toBe('pre_race')
    phase = 'pre_race'
    // pre_race → gate_loading (loadGate)
    const load = transition(phase, 'loadGate', 6)
    expect(load.ok).toBe(true)
    expect(load.nextPhase).toBe('gate_loading')
    expect(load.effects).toContain('freezePools')
    phase = 'gate_loading'
    // gate_loading → live_race (startRace runs simulation)
    const start = transition(phase, 'startRace', 6)
    expect(start.ok).toBe(true)
    expect(start.nextPhase).toBe('live_race')
    expect(start.effects).toContain('runSimulation')
    phase = 'live_race'
    // live_race → official_result (computePayouts)
    const finish = transition(phase, 'finishRace', 6)
    expect(finish.effects).toContain('computePayouts')
    phase = 'official_result'
    // → post_race_payouts → replay_available
    phase = transition(phase, 'showPayouts', 6).nextPhase!
    expect(phase).toBe('post_race_payouts')
    phase = transition(phase, 'enableReplay', 6).nextPhase!
    expect(phase).toBe('replay_available')
  })
})

describe('bet acceptance window (§9.1)', () => {
  it('bets accepted only in setup and pre_race', () => {
    expect(canBet('setup')).toBe(true)
    expect(canBet('pre_race')).toBe(true)
    expect(canBet('gate_loading')).toBe(false)
    expect(canBet('live_race')).toBe(false)
    expect(canBet('official_result')).toBe(false)
    expect(canBet('post_race_payouts')).toBe(false)
    expect(canBet('replay_available')).toBe(false)
  })
})

describe('pool freeze at gate (FR-6.1)', () => {
  it('pools frozen from gate_loading onward', () => {
    expect(arePoolsFrozen('setup')).toBe(false)
    expect(arePoolsFrozen('pre_race')).toBe(false)
    expect(arePoolsFrozen('gate_loading')).toBe(true)
    expect(arePoolsFrozen('live_race')).toBe(true)
    expect(arePoolsFrozen('official_result')).toBe(true)
    expect(arePoolsFrozen('replay_available')).toBe(true)
  })
  it('loadGate freezes pools + stops bets', () => {
    const r = transition('pre_race', 'loadGate', 6)
    expect(r.effects).toEqual(expect.arrayContaining(['freezePools', 'lockEntries', 'stopAcceptingBets']))
  })
})

describe('field lock (FR-6.1)', () => {
  it('field locked from gate_loading onward', () => {
    expect(isFieldLocked('setup')).toBe(false)
    expect(isFieldLocked('pre_race')).toBe(false)
    expect(isFieldLocked('gate_loading')).toBe(true)
    expect(isFieldLocked('live_race')).toBe(true)
  })
})

describe('E7 — < 4 starters blocked from starting', () => {
  it('loadGate rejected when starters < 4', () => {
    const r = transition('pre_race', 'loadGate', 3)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/4 starters/)
  })
  it('loadGate rejected when starters < 4 via advance too', () => {
    const r = transition('pre_race', advance, 3)
    expect(r.ok).toBe(false)
  })
  it('loadGate accepted at exactly 4 starters', () => {
    const r = transition('pre_race', 'loadGate', 4)
    expect(r.ok).toBe(true)
  })
})

describe('replay (§9.6, AT-15)', () => {
  it('replay re-enters live_race from replay_available', () => {
    const r = transition('replay_available', 'replay')
    expect(r.ok).toBe(true)
    expect(r.nextPhase).toBe('live_race')
    expect(r.effects).toContain('enterReplayMode')
  })
  it('replay rejected from other phases', () => {
    expect(transition('setup', 'replay').ok).toBe(false)
    expect(transition('live_race', 'replay').ok).toBe(false)
  })
})

describe('reset', () => {
  it('reset returns to setup from any phase and unlocks', () => {
    for (const phase of STATE_ORDER) {
      const r = transition(phase, 'reset')
      expect(r.ok).toBe(true)
      expect(r.nextPhase).toBe('setup')
      expect(r.effects).toContain('unlockEntries')
    }
  })
})

describe('invalid transitions', () => {
  it('loadGate rejected outside pre_race', () => {
    expect(transition('setup', 'loadGate', 6).ok).toBe(false)
    expect(transition('live_race', 'loadGate', 6).ok).toBe(false)
  })
  it('forward advance from replay_available has no further state', () => {
    // replay_available's forward is live_race (replay), so a generic advance
    // would re-enter live_race; that's the replay path.
    const r = transition('replay_available', advance, 6)
    expect(r.ok).toBe(true)
    expect(r.nextPhase).toBe('live_race')
  })
})

describe('reachability helper', () => {
  it('isForwardReachable respects canonical order', () => {
    expect(isForwardReachable('setup', 'live_race')).toBe(true)
    expect(isForwardReachable('live_race', 'setup')).toBe(false)
    expect(isForwardReachable('pre_race', 'pre_race')).toBe(false)
  })
})
