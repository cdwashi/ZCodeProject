// Asserts the shipped data files are internally consistent and match the
// shapes the engines expect. Guards against silent drift if anyone edits the
// JSON. Covers: model_weights_v1, par_tables_v1, neutral_meet.
import { describe, it, expect } from 'vitest'
import { CLASS_LEVEL } from '@/contracts/enums'
import { currentMeetFactorsSchema } from '@/contracts/schemas'
import {
  modelWeights,
  parTables,
  neutralMeet,
  parTimeFor,
  baseParFor,
  timeBoundsFor,
  nearestDistance,
} from './index'

describe('model_weights_v1.json', () => {
  it('blend weights sum to 1.0 and cover A–E', () => {
    const w = modelWeights.blendWeights
    const keys = Object.keys(w).sort()
    expect(keys).toEqual(['A', 'B', 'C', 'D', 'E'])
    const sum = w.A + w.B + w.C + w.D + w.E
    expect(sum).toBeCloseTo(1.0, 9)
  })

  it('component B sub-weights sum to 1.0 with 5 recency weights summing to 1.0', () => {
    const b = modelWeights.componentB_speedFigure
    expect(b.bestOfLast3 + b.recencyWeightedAverage + b.trend).toBeCloseTo(1.0, 9)
    const r = b.recencyWeights
    expect(r).toHaveLength(5)
    expect(r.reduce((a, x) => a + x, 0)).toBeCloseTo(1.0, 9)
    // Recency weights must be monotonically decreasing (most-recent first).
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeLessThanOrEqual(r[i - 1])
  })

  it('component A sub-weights sum to 1.0', () => {
    const a = modelWeights.componentA_ainslie
    expect(a.class + a.formCycle + a.consistency + a.connections + a.postWeight).toBeCloseTo(
      1.0,
      9,
    )
  })

  it('pace matchup matrix has all 4 styles × 4 scenarios', () => {
    const m = modelWeights.componentC_pace.matchupMatrix as Record<
      string,
      Record<string, number>
    >
    for (const style of ['E', 'EP', 'P', 'S'] as const) {
      expect(m[style]).toBeDefined()
      for (const scn of ['soft', 'honest', 'contested', 'meltdown']) {
        expect(typeof m[style][scn]).toBe('number')
        expect(m[style][scn]).toBeGreaterThanOrEqual(0)
        expect(m[style][scn]).toBeLessThanOrEqual(100)
      }
    }
  })

  it('component D has a positive temperature and non-empty coefficients', () => {
    expect(modelWeights.componentD_benter.temperature).toBeGreaterThan(0)
    expect(Object.keys(modelWeights.componentD_benter.coefficients).length).toBeGreaterThanOrEqual(
      8,
    )
  })

  it('probability blend is 70/30 and softmax scale > 0', () => {
    const p = modelWeights.probabilityBlend
    expect(p.blendComposite + p.blendBenter).toBeCloseTo(1.0, 9)
    expect(p.blendComposite).toBeCloseTo(0.7, 9)
    expect(p.softmaxScaleConstant).toBeGreaterThan(0)
  })

  it('market pool shares sum to 1.0', () => {
    const s = modelWeights.marketModel.poolShares
    const total = Object.values(s).reduce((a, x) => a + x, 0)
    expect(total).toBeCloseTo(1.0, 9)
  })

  it('all confidence deductions are positive integers', () => {
    const c = modelWeights.confidence
    for (const v of Object.values(c)) expect(v).toBeGreaterThan(0)
  })
})

describe('par_tables_v1.json', () => {
  it('covers every distance × class combination for parTime and basePar', () => {
    for (const dist of parTables.distances) {
      for (const cls of CLASS_LEVEL) {
        expect(parTimeFor(dist, cls), `parTime ${dist}f ${cls}`).toBeDefined()
        expect(baseParFor(dist, cls), `basePar ${dist}f ${cls}`).toBeDefined()
      }
    }
  })

  it('higher class → faster par time (lower) at a fixed distance', () => {
    const dist = 6
    const low = parTimeFor(dist, 'maiden_claiming')!
    const high = parTimeFor(dist, 'stakes_graded_1')!
    expect(high).toBeLessThan(low)
  })

  it('higher class → higher base par figure at a fixed distance', () => {
    const dist = 8
    expect(baseParFor(dist, 'stakes_graded_1')!).toBeGreaterThan(
      baseParFor(dist, 'maiden_claiming')!,
    )
  })

  it('time bounds cover every distance and min < max', () => {
    for (const dist of parTables.distances) {
      const b = timeBoundsFor(dist)!
      expect(b[0]).toBeLessThan(b[1])
    }
  })

  it('par time scales with distance (longer = slower)', () => {
    const cls = 'allowance'
    let prev = 0
    for (const d of parTables.distances) {
      const t = parTimeFor(d, cls)!
      expect(t).toBeGreaterThan(prev)
      prev = t
    }
  })

  it('nearestDistance snaps half-steps to table entries', () => {
    expect(nearestDistance(6)).toBe(6)
    expect(parTables.distances).toContain(nearestDistance(6.5))
  })

  it('constants match §6.2 / §7.5 norms', () => {
    expect(parTables.constants.lengthsPerSecond).toBeCloseTo(0.17)
    expect(parTables.constants.speedFigureSecondsPerPoint).toBeCloseTo(2.2)
    expect(parTables.constants.surfaceDiscount).toBeCloseTo(0.08)
  })
})

describe('neutral_meet.json', () => {
  it('validates against currentMeetFactorsSchema', () => {
    expect(() => currentMeetFactorsSchema.parse(neutralMeet)).not.toThrow()
  })

  it('is fully neutral: all multipliers 1.0, no favored wind', () => {
    expect(neutralMeet.postBias.byPost.every((m) => m === 1.0)).toBe(true)
    expect(neutralMeet.surfaceBias.frontRunner).toBe(1.0)
    expect(neutralMeet.surfaceBias.closer).toBe(1.0)
    expect(neutralMeet.favoredWindDirection).toBeUndefined()
    expect(neutralMeet.jockeyForm).toEqual([])
    expect(neutralMeet.trainerForm).toEqual([])
  })
})
