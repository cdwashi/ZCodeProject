/**
 * AI generator tests. Uses a LOCAL mulberry32 Rng stub so these tests don't
 * depend on core/rng.ts (kept decoupled for squad isolation). The stub
 * implements the full Rng interface from contracts.
 */
import { describe, it, expect } from 'vitest'
import { generateAiHorse } from './aiGenerator'
import { baseParFor, parTimeFor, nearestDistance } from '@/data'
import { parTables } from '@/data'
import type { Rng } from '@/contracts'

/** Local mulberry32 Rng matching the contract interface. */
function makeRng(seed: number): Rng {
  let s = seed >>> 0
  let spare: number | null = null
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    gaussian: (mean = 0, sigma = 1) => {
      if (spare !== null) {
        const v = spare
        spare = null
        return mean + sigma * v
      }
      let u = 0
      let v = 0
      let r = 0
      do {
        u = next() * 2 - 1
        v = next() * 2 - 1
        r = u * u + v * v
      } while (r === 0 || r >= 1)
      const mul = Math.sqrt((-2 * Math.log(r)) / r)
      spare = v * mul
      return mean + sigma * (u * mul)
    },
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    fork: (label: string): Rng => {
      let h = 0x811c9dc5
      for (let i = 0; i < label.length; i++) {
        h ^= label.charCodeAt(i)
        h = Math.imul(h, 0x01000193) >>> 0
      }
      return makeRng((Math.imul(s, 0x9e3779b1) ^ h) >>> 0)
    },
    get state() {
      return s >>> 0
    },
  }
}

const ctx = (archetype: 'star' | 'solid' | 'average' | 'longshot' | 'random', seed: number) => ({
  surface: 'dirt' as const,
  distanceFurlongs: 6,
  classLevel: 'allowance' as const,
  archetype,
  rng: makeRng(seed),
  todayIso: '2026-07-01',
})

describe('generateAiHorse (§5.6)', () => {
  it('produces a horse with 5–8 past performances', () => {
    const { horse } = generateAiHorse(ctx('star', 12345))
    expect(horse.pastPerformances.length).toBeGreaterThanOrEqual(5)
    expect(horse.pastPerformances.length).toBeLessThanOrEqual(8)
  })

  it('every generated PP has no hard validation errors (§5.6 internal consistency)', () => {
    const { horse, warnings } = generateAiHorse(ctx('solid', 42))
    // warnings array collects any errors from re-validation; must be empty.
    expect(warnings).toEqual([])
    // Also sanity: every PP is provenance ai_generated and badged.
    expect(horse.pastPerformances.every((pp) => pp.provenance === 'ai_generated')).toBe(true)
    expect(horse.provenance).toBe('ai_generated')
  })

  it('is deterministic: same seed → identical horse', () => {
    const a = generateAiHorse(ctx('average', 999))
    const b = generateAiHorse(ctx('average', 999))
    expect(JSON.stringify(a.horse)).toBe(JSON.stringify(b.horse))
  })

  it('running-style consistency: an E horse is 1st–3rd at the quarter call in ≥60% of records', () => {
    // Generate several horses until we get an E-style one.
    for (let seed = 1; seed < 200; seed++) {
      const { horse } = generateAiHorse(ctx('star', seed))
      if (horse.runningStyle !== 'E') continue
      const frontCount = horse.pastPerformances.filter(
        (pp) => pp.callPositions.quarter <= 3,
      ).length
      const ratio = frontCount / horse.pastPerformances.length
      expect(ratio).toBeGreaterThanOrEqual(0.6)
      return
    }
    // If no E horse found in 200 tries, that itself would be a bug — fail loudly.
    expect.fail('No E-style horse generated in 200 seeds')
  })

  it('speed figures are within ±3 of the §6.2-implied figure', () => {
    const { horse } = generateAiHorse(ctx('longshot', 7))
    for (const pp of horse.pastPerformances) {
      const distKey = nearestDistance(pp.distanceFurlongs)
      const base = baseParFor(distKey, pp.classLevel)!
      const par = parTimeFor(distKey, pp.classLevel)!
      const implied = Math.round(
        base - parTables.constants.speedFigureSecondsPerPoint * (pp.finalTimeSec - par) - pp.trackVariant,
      )
      expect(Math.abs(pp.speedFigure! - implied)).toBeLessThanOrEqual(3)
    }
  })

  it('race dates are spaced 14–60 days apart and most recent within 45 days', () => {
    const { horse } = generateAiHorse(ctx('average', 555))
    const dates = horse.pastPerformances.map((pp) => pp.raceDate).sort()
    for (let i = 1; i < dates.length; i++) {
      const gap = Math.round(
        (new Date(dates[i]!).getTime() - new Date(dates[i - 1]!).getTime()) / 86_400_000,
      )
      expect(gap).toBeGreaterThanOrEqual(14)
      expect(gap).toBeLessThanOrEqual(60)
    }
    // Most recent within 45 days of today (2026-07-01).
    const mostRecent = dates[dates.length - 1]!
    const daysSince = Math.round(
      (new Date('2026-07-01').getTime() - new Date(mostRecent).getTime()) / 86_400_000,
    )
    expect(daysSince).toBeLessThanOrEqual(45)
  })

  it('class movement between consecutive races is ≤ 1 step (with occasional exceptions allowed)', () => {
    const { horse } = generateAiHorse(ctx('star', 31337))
    // Allow up to 1 exception in the whole record (the 15% occasional clause).
    let bigJumps = 0
    const ordered = [...horse.pastPerformances].sort((a, b) =>
      a.raceDate < b.raceDate ? -1 : 1,
    )
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]!.classLevel
      const curr = ordered[i]!.classLevel
      const delta = Math.abs(
        ['maiden_claiming', 'maiden_special', 'claiming', 'starter_allowance', 'allowance', 'stakes_listed', 'stakes_graded_3', 'stakes_graded_2', 'stakes_graded_1'].indexOf(curr) -
        ['maiden_claiming', 'maiden_special', 'claiming', 'starter_allowance', 'allowance', 'stakes_listed', 'stakes_graded_3', 'stakes_graded_2', 'stakes_graded_1'].indexOf(prev),
      )
      if (delta > 1) bigJumps++
    }
    expect(bigJumps).toBeLessThanOrEqual(1)
  })

  it('produces plausible final times within the per-distance bound', () => {
    const { horse } = generateAiHorse(ctx('solid', 2024))
    for (const pp of horse.pastPerformances) {
      const bound = parTables.timeBounds[String(nearestDistance(pp.distanceFurlongs))]!
      expect(pp.finalTimeSec).toBeGreaterThanOrEqual(bound[0])
      expect(pp.finalTimeSec).toBeLessThanOrEqual(bound[1])
    }
  })
})
