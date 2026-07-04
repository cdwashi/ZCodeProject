/**
 * Handicapping tests (PRD §6; acceptance AT-3, AT-5, AT-6, AT-4).
 *
 * Builds a realistic 6-horse fixture field with varying ability, then asserts:
 *  - AT-3: 5 component scores per horse, pWin sums to 1 within 1e-9, fair odds,
 *    confidence, ≥2 reason codes per horse.
 *  - AT-5: Harville column sums (pFirst/pSecond/pThird each sum to 1).
 *  - AT-6: blend weights match model_weights_v1.json.
 *  - AT-4: removing data (deleting fractional times) lowers confidence.
 *  - Determinism: identical input → identical output.
 */

import { describe, it, expect } from 'vitest'
import { v4 as uuid } from 'uuid'
import { handicap } from './handicap'
import { paceScenario } from './componentC'
import { modelWeights } from '@/data'
import type {
  CurrentMeetFactors,
  Entry,
  HandicapEntrant,
  Horse,
  PastPerformance,
  Race,
} from '@/contracts'
import { neutralMeet } from '@/data'

const UUID = () => uuid()
const today = '2026-07-01'

/** Build one PastPerformance with tunable ability knobs. */
function mkPp(opts: {
  finishPosition: number
  marginLengths: number
  fieldSize?: number
  finalTimeSec: number
  speedFigure?: number
  classLevel?: PastPerformance['classLevel']
  surface?: PastPerformance['surface']
  distance?: number
  raceDate?: string
  quarterCall?: number
  halfSec?: number
  closingFractionSec?: number
  trouble?: PastPerformance['troubleFlags']
}): PastPerformance {
  const fieldSize = opts.fieldSize ?? 8
  return {
    id: UUID(),
    provenance: 'manual',
    importedAt: today,
    raceDate: opts.raceDate ?? '2026-06-15',
    trackCode: 'SA',
    raceNumber: 1,
    distanceFurlongs: opts.distance ?? 6,
    surface: opts.surface ?? 'dirt',
    trackCondition: 'fast',
    classLevel: opts.classLevel ?? 'allowance',
    fieldSize,
    trackVariant: 0,
    postPosition: 1,
    weightCarriedLbs: 120,
    callPositions: {
      start: opts.quarterCall ?? opts.finishPosition,
      quarter: opts.quarterCall ?? opts.finishPosition,
      half: opts.finishPosition,
      stretch: opts.finishPosition,
      finish: opts.finishPosition,
    },
    beatenLengthsAtCalls: { finish: opts.marginLengths },
    fractionalTimes: {
      quarterSec: 22.4,
      halfSec: opts.halfSec ?? 45.6,
      sixFurlongSec: 58.1,
    },
    finalTimeSec: opts.finalTimeSec,
    finishPosition: opts.finishPosition,
    marginLengths: opts.marginLengths,
    speedFigure: opts.speedFigure,
    closingFractionSec: opts.closingFractionSec ?? 12.5,
    troubleFlags: opts.trouble ?? [],
  }
}

/** Build a horse with N performances of a given ability profile. */
function mkHorse(
  name: string,
  runningStyle: Horse['runningStyle'],
  pps: PastPerformance[],
): Horse {
  return {
    id: UUID(),
    name,
    age: 4,
    sex: 'colt',
    defaultTrainer: 'T. Ainer',
    defaultJockey: 'J. Rider',
    runningStyle,
    silksColor: '#112233',
    provenance: 'manual',
    pastPerformances: pps,
  }
}

/** A 6-horse field: a star, two solid, two average, a longshot. */
function fixtureField(): { horses: Horse[]; entries: Entry[] } {
  // Star: wins, fast times, high figures, front-runner.
  const star = mkHorse('Star', 'E', [
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 68.5, speedFigure: 102, quarterCall: 1 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 69.0, speedFigure: 100, raceDate: '2026-05-18', quarterCall: 1 }),
    mkPp({ finishPosition: 2, marginLengths: 1.0, finalTimeSec: 69.5, speedFigure: 98, raceDate: '2026-04-20', quarterCall: 2 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 68.8, speedFigure: 101, raceDate: '2026-03-22', quarterCall: 1 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 69.2, speedFigure: 99, raceDate: '2026-02-20', quarterCall: 1 }),
  ])
  // Solid closer.
  const closer = mkHorse('Closer', 'S', [
    mkPp({ finishPosition: 2, marginLengths: 1.5, finalTimeSec: 70.0, speedFigure: 95, quarterCall: 6, closingFractionSec: 12.0 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 70.2, speedFigure: 94, raceDate: '2026-05-19', quarterCall: 5, closingFractionSec: 12.1 }),
    mkPp({ finishPosition: 3, marginLengths: 2.0, finalTimeSec: 70.5, speedFigure: 92, raceDate: '2026-04-21', quarterCall: 6 }),
    mkPp({ finishPosition: 2, marginLengths: 1.0, finalTimeSec: 70.3, speedFigure: 93, raceDate: '2026-03-23', quarterCall: 5 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 70.1, speedFigure: 94, raceDate: '2026-02-21', quarterCall: 6 }),
  ])
  // Average stalker.
  const stalker = mkHorse('Stalker', 'P', [
    mkPp({ finishPosition: 3, marginLengths: 2.5, finalTimeSec: 70.5, speedFigure: 90, quarterCall: 3 }),
    mkPp({ finishPosition: 4, marginLengths: 3.0, finalTimeSec: 70.8, speedFigure: 89, raceDate: '2026-05-20', quarterCall: 3 }),
    mkPp({ finishPosition: 3, marginLengths: 2.0, finalTimeSec: 70.4, speedFigure: 90, raceDate: '2026-04-22', quarterCall: 4 }),
    mkPp({ finishPosition: 2, marginLengths: 1.5, finalTimeSec: 70.2, speedFigure: 91, raceDate: '2026-03-24', quarterCall: 3 }),
    mkPp({ finishPosition: 4, marginLengths: 3.5, finalTimeSec: 71.0, speedFigure: 88, raceDate: '2026-02-22', quarterCall: 4 }),
  ])
  // Solid presser.
  const presser = mkHorse('Presser', 'EP', [
    mkPp({ finishPosition: 2, marginLengths: 1.0, finalTimeSec: 69.8, speedFigure: 96, quarterCall: 2 }),
    mkPp({ finishPosition: 3, marginLengths: 2.0, finalTimeSec: 70.2, speedFigure: 94, raceDate: '2026-05-21', quarterCall: 2 }),
    mkPp({ finishPosition: 2, marginLengths: 1.5, finalTimeSec: 70.0, speedFigure: 95, raceDate: '2026-04-23', quarterCall: 3 }),
    mkPp({ finishPosition: 1, marginLengths: 0, finalTimeSec: 69.5, speedFigure: 97, raceDate: '2026-03-25', quarterCall: 2 }),
    mkPp({ finishPosition: 3, marginLengths: 2.5, finalTimeSec: 70.5, speedFigure: 93, raceDate: '2026-02-23', quarterCall: 3 }),
  ])
  // Average midpack.
  const midpack = mkHorse('Midpack', 'P', [
    mkPp({ finishPosition: 4, marginLengths: 3.0, finalTimeSec: 70.8, speedFigure: 88, quarterCall: 4 }),
    mkPp({ finishPosition: 5, marginLengths: 4.0, finalTimeSec: 71.2, speedFigure: 86, raceDate: '2026-05-22', quarterCall: 5 }),
    mkPp({ finishPosition: 4, marginLengths: 3.5, finalTimeSec: 71.0, speedFigure: 87, raceDate: '2026-04-24', quarterCall: 4 }),
    mkPp({ finishPosition: 3, marginLengths: 2.5, finalTimeSec: 70.6, speedFigure: 89, raceDate: '2026-03-26', quarterCall: 4 }),
    mkPp({ finishPosition: 5, marginLengths: 4.5, finalTimeSec: 71.4, speedFigure: 85, raceDate: '2026-02-24', quarterCall: 5 }),
  ])
  // Longshot.
  const longshot = mkHorse('Longshot', 'S', [
    mkPp({ finishPosition: 6, marginLengths: 8.0, finalTimeSec: 72.5, speedFigure: 78, quarterCall: 7 }),
    mkPp({ finishPosition: 7, marginLengths: 10.0, finalTimeSec: 73.0, speedFigure: 76, raceDate: '2026-05-23', quarterCall: 8 }),
    mkPp({ finishPosition: 5, marginLengths: 6.0, finalTimeSec: 72.0, speedFigure: 80, raceDate: '2026-04-25', quarterCall: 7 }),
    mkPp({ finishPosition: 6, marginLengths: 9.0, finalTimeSec: 72.8, speedFigure: 77, raceDate: '2026-03-27', quarterCall: 8 }),
    mkPp({ finishPosition: 8, marginLengths: 12.0, finalTimeSec: 73.5, speedFigure: 74, raceDate: '2026-02-25', quarterCall: 8 }),
  ])

  const horses = [star, presser, closer, stalker, midpack, longshot]
  const entries: Entry[] = horses.map((h, i) => ({
    horseId: h.id,
    postPosition: i + 1,
    programNumber: i + 1,
    jockey: h.defaultJockey,
    trainer: h.defaultTrainer,
    weightCarriedLbs: 120,
    scratched: false,
  }))
  return { horses, entries }
}

function fixtureRace(entries: Entry[], meet: CurrentMeetFactors): Race {
  return {
    id: UUID(),
    name: 'Test Race',
    trackCode: 'SA',
    surface: 'dirt',
    distanceFurlongs: 6,
    condition: 'fast',
    classLevel: 'allowance',
    weather: 'clear',
    windDirection: 'N',
    windSpeedMph: 0,
    date: today,
    meetFactorsId: meet.id,
    entries,
    status: 'draft',
  }
}

function runHandicap() {
  const { horses, entries } = fixtureField()
  const race = fixtureRace(entries, neutralMeet)
  const entrants: HandicapEntrant[] = horses.map((h, i) => ({
    horse: h,
    entry: entries[i]!,
    performances: h.pastPerformances,
  }))
  return handicap({ race, meet: neutralMeet, entrants })
}

describe('handicap — AT-3 component scores & probabilities (§6.6)', () => {
  it('emits exactly 5 components (A–E) per horse', () => {
    const out = runHandicap()
    for (const h of out.perHorse) {
      expect(h.components).toHaveLength(5)
      const keys = h.components.map((c) => c.component).sort()
      expect(keys).toEqual(['A', 'B', 'C', 'D', 'E'])
    }
  })

  it('win probabilities sum to 1 within 1e-9', () => {
    const out = runHandicap()
    const sum = out.perHorse.reduce((a, h) => a + h.pWin, 0)
    expect(sum).toBeCloseTo(1, 9)
  })

  it('place and show probabilities are consistent (pShow ≥ pPlace ≥ pWin)', () => {
    const out = runHandicap()
    for (const h of out.perHorse) {
      expect(h.pShow).toBeGreaterThanOrEqual(h.pPlace - 1e-9)
      expect(h.pPlace).toBeGreaterThanOrEqual(h.pWin - 1e-9)
    }
  })

  it('produces fair odds, confidence, and ≥2 reason codes per horse', () => {
    const out = runHandicap()
    for (const h of out.perHorse) {
      expect(h.fairOddsDecimal).toBeGreaterThan(0)
      expect(h.fairOddsFraction).toMatch(/^\d+-\d+$/)
      expect(h.confidence).toBeGreaterThanOrEqual(0)
      expect(h.confidence).toBeLessThanOrEqual(100)
      expect(h.reasonCodes.length).toBeGreaterThanOrEqual(2)
      expect(h.reasonCodes.length).toBeLessThanOrEqual(5)
    }
  })

  it('ranks the star horse highest (differentiates the field)', () => {
    const out = runHandicap()
    // The star (program 1) should have the top pWin in this fixture.
    const top = [...out.perHorse].sort((a, b) => b.pWin - a.pWin)[0]!
    expect(top.programNumber).toBe(1)
    // And the longshot (program 6) the lowest.
    const bottom = [...out.perHorse].sort((a, b) => a.pWin - b.pWin)[0]!
    expect(bottom.programNumber).toBe(6)
  })

  it('projected finish is a permutation of 1..N', () => {
    const out = runHandicap()
    const finishes = out.perHorse.map((h) => h.projectedFinish).sort((a, b) => a - b)
    expect(finishes).toEqual([1, 2, 3, 4, 5, 6])
  })
})

describe('handicap — AT-5 Harville column sums (§6.6)', () => {
  it('pFirst, pSecond, pThird each sum to 1', () => {
    const out = runHandicap()
    const sumFirst = out.perHorse.reduce((a, h) => a + h.pFirst, 0)
    const sumSecond = out.perHorse.reduce((a, h) => a + h.pSecond, 0)
    const sumThird = out.perHorse.reduce((a, h) => a + h.pThird, 0)
    expect(sumFirst).toBeCloseTo(1, 9)
    expect(sumSecond).toBeCloseTo(1, 9)
    expect(sumThird).toBeCloseTo(1, 9)
  })

  it('pFirst equals pWin for each horse', () => {
    const out = runHandicap()
    for (const h of out.perHorse) {
      expect(h.pFirst).toBeCloseTo(h.pWin, 9)
    }
  })
})

describe('handicap — AT-6 weights match model_weights_v1.json (§6.6)', () => {
  it('echoes the fixed blend weights', () => {
    const out = runHandicap()
    expect(out.weights).toEqual(modelWeights.blendWeights)
    expect(out.weights.A).toBeCloseTo(0.22, 9)
    expect(out.weights.B).toBeCloseTo(0.26, 9)
    expect(out.weights.C).toBeCloseTo(0.20, 9)
    expect(out.weights.D).toBeCloseTo(0.24, 9)
    expect(out.weights.E).toBeCloseTo(0.08, 9)
  })
})

describe('handicap — AT-4 missing data lowers confidence (§6.6)', () => {
  it('a horse with <5 performances has lower confidence than the full-data version', () => {
    // Full-data field.
    const full = runHandicap()
    const fullMidpackConf = full.perHorse.find((h) => h.programNumber === 5)!.confidence

    // Re-run with midpack stripped to 2 performances.
    const { horses, entries } = fixtureField()
    const race = fixtureRace(entries, neutralMeet)
    const midpack = horses[4]!
    midpack.pastPerformances = midpack.pastPerformances.slice(0, 2)
    const entrants: HandicapEntrant[] = horses.map((h, i) => ({
      horse: h,
      entry: entries[i]!,
      performances: h.pastPerformances,
    }))
    const reduced = handicap({ race, meet: neutralMeet, entrants })
    const reducedMidpackConf = reduced.perHorse.find((h) => h.programNumber === 5)!.confidence

    expect(reducedMidpackConf).toBeLessThan(fullMidpackConf)
    // And a warning chip is present.
    const mid = reduced.perHorse.find((h) => h.programNumber === 5)!
    expect(mid.warnings.some((w) => /Insufficient data/.test(w))).toBe(true)
    expect(mid.confidenceDeductions.some((d) => /past performances/.test(d.reason))).toBe(true)
  })
})

describe('handicap — determinism (NFR-1)', () => {
  it('identical input produces identical computed output', () => {
    // The engine is pure; only test-fixture UUIDs vary between runs. Compare
    // the deterministic content (scores, probabilities, ratings) by stripping
    // the volatile id fields.
    const strip = (s: string) =>
      s
        .replace(/"raceId":"[^"]*"/g, '"raceId":"X"')
        .replace(/"horseId":"[^"]*"/g, '"horseId":"X"')
    const a = strip(JSON.stringify(runHandicap()))
    const b = strip(JSON.stringify(runHandicap()))
    expect(a).toBe(b)
  })
})

describe('paceScenario (§6.3)', () => {
  it('classifies field scenarios correctly', () => {
    expect(paceScenario(['S', 'P'])).toBe('soft')
    expect(paceScenario(['E', 'S', 'P'])).toBe('soft')
    expect(paceScenario(['E', 'EP'])).toBe('honest')
    expect(paceScenario(['E', 'EP', 'E'])).toBe('contested')
    expect(paceScenario(['E', 'EP', 'E', 'EP'])).toBe('meltdown')
  })
})

describe('handicap — field confidence (§6.6)', () => {
  it('field confidence is the mean of entrant confidences', () => {
    const out = runHandicap()
    const mean = out.perHorse.reduce((a, h) => a + h.confidence, 0) / out.perHorse.length
    expect(out.fieldConfidence).toBeCloseTo(mean, 0)
  })
})
