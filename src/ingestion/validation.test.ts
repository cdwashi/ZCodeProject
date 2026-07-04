import { describe, it, expect, beforeEach } from 'vitest'
import { validatePastPerformance } from './validation'
import type { PastPerformance } from '@/contracts'

const base: PastPerformance = {
  id: '00000000-0000-4000-8000-000000000001',
  provenance: 'manual',
  importedAt: '2026-07-01',
  raceDate: '2026-06-15',
  trackCode: 'SA',
  raceNumber: 5,
  distanceFurlongs: 6,
  surface: 'dirt',
  trackCondition: 'fast',
  classLevel: 'allowance',
  fieldSize: 8,
  trackVariant: 0,
  postPosition: 1,
  weightCarriedLbs: 120,
  callPositions: { start: 2, quarter: 1, half: 1, stretch: 1, finish: 1 },
  beatenLengthsAtCalls: { finish: 0 },
  fractionalTimes: { quarterSec: 22.4, halfSec: 45.6, sixFurlongSec: 58.1 },
  finalTimeSec: 70.2,
  finishPosition: 1,
  marginLengths: 0,
  troubleFlags: [],
}

describe('validatePastPerformance — happy path (§5.5)', () => {
  beforeEach(() => {
    // No future-date interference: raceDate 2026-06-15 must read as past.
  })
  it('accepts a fully valid winner record', () => {
    const r = validatePastPerformance(base)
    expect(r.ok).toBe(true)
    expect(r.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
  })

  it('accepts a valid loser record with positive margin', () => {
    const r = validatePastPerformance({
      ...base,
      finishPosition: 3,
      marginLengths: 2.5,
      beatenLengthsAtCalls: { quarter: 1, half: 1.5, stretch: 2, finish: 2.5 },
      callPositions: { start: 4, quarter: 3, half: 3, stretch: 3, finish: 3 },
    })
    expect(r.ok).toBe(true)
  })
})

describe('validatePastPerformance — rejections (§5.5, E1–E5)', () => {
  it('E1: finishPosition > fieldSize is an error', () => {
    const r = validatePastPerformance({ ...base, finishPosition: 9, marginLengths: 1, beatenLengthsAtCalls: { finish: 1 } })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.field === 'finishPosition')).toBe(true)
  })

  it('E1: a call position > fieldSize is an error', () => {
    const r = validatePastPerformance({ ...base, callPositions: { ...base.callPositions, quarter: 12 } })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.field === 'callPositions.quarter')).toBe(true)
  })

  it('fractional times not strictly increasing is an error', () => {
    const r = validatePastPerformance({
      ...base,
      fractionalTimes: { quarterSec: 45, halfSec: 22 }, // reversed
    })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => /must be > previous/.test(i.message))).toBe(true)
  })

  it('finalTimeSec outside the plausible window is an error', () => {
    const r = validatePastPerformance({ ...base, finalTimeSec: 200 }) // way too slow for 6f
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.field === 'finalTimeSec')).toBe(true)
  })

  it('winner with non-zero marginLengths is an error', () => {
    const r = validatePastPerformance({ ...base, finishPosition: 1, marginLengths: 1.5 })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.field === 'marginLengths')).toBe(true)
  })

  it('future raceDate is an error', () => {
    const r = validatePastPerformance({ ...base, raceDate: '2099-01-01' })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.field === 'raceDate' && /future/.test(i.message))).toBe(true)
  })

  it('E2: missing speedFigure is a non-blocking warning, not error', () => {
    const { speedFigure: _sf, ...noFig } = base
    void _sf
    const r = validatePastPerformance(noFig)
    expect(r.ok).toBe(true) // warning only
    expect(r.issues.some((i) => i.field === 'speedFigure' && i.severity === 'warning')).toBe(true)
  })

  it('rejects bad enum values structurally', () => {
    const r = validatePastPerformance({ ...base, surface: 'concrete' as never })
    expect(r.ok).toBe(false)
  })
})
