/**
 * Simulation tests (PRD §7; acceptance AT-7, AT-8, AT-15).
 *
 * Builds a fixture field with direct AbilityParams (abilities.ts is exercised
 * via the handicapping integration later), then asserts:
 *  - AT-7: same seed + same inputs ⇒ byte-identical RaceResult.
 *  - AT-8: different seed ⇒ different outcomes (favorite ≠ 100% win rate).
 *  - AT-15: the position table is complete (every tick, every horse) and the
 *    official order is a strict permutation with no dead heat.
 *  - Structural: officialOrder covers all entrants; margins[0]===0; finalTime
 *    plausible; event log non-empty (gate break at minimum).
 */

import { describe, it, expect } from 'vitest'
import { v4 as uuid } from 'uuid'
import { simulate } from './simulate'
import type { AbilityParams, Entry, Horse, PastPerformance, Race, SimEntrant } from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'
import { neutralMeet } from '@/data'

const UUID = () => uuid()
const today = '2026-07-01'

/** Build an AbilityParams for a given ability level + style. */
function ability(program: number, style: RunningStyle, level: number): AbilityParams {
  // level 0..1, higher = better. baseSpeed in furlongs/sec.
  // 6f in ~70s → ~0.0857 f/s avg; level maps 0.078 (slow) .. 0.092 (fast).
  const baseSpeed = 0.078 + level * 0.014
  const styleBase: Record<RunningStyle, { early: number; late: number }> = {
    E: { early: 1.08, late: 0.94 },
    EP: { early: 1.04, late: 0.98 },
    P: { early: 0.96, late: 1.04 },
    S: { early: 0.90, late: 1.10 },
  }
  const sb = styleBase[style]
  return {
    programNumber: program,
    horseId: UUID(),
    runningStyle: style,
    baseSpeed,
    earlySpeed: sb.early,
    lateSpeed: sb.late,
    stamina: 0.85 + level * 0.2,
    variance: 0.12,
    energyReserve0: 1.0,
    postBiasMultiplier: 1.0,
    windMultiplier: 1.0,
    surfaceStyleMultiplier: 1.0,
    connectionsMultiplier: 1.0,
  }
}

/** A 6-horse field: favorite front-runner, two solid, two average, longshot closer. */
function fixtureEntrants(): SimEntrant[] {
  const profiles: Array<[RunningStyle, number]> = [
    ['E', 1.0], // program 1, star front-runner (favorite)
    ['EP', 0.8], // program 2
    ['S', 0.75], // program 3
    ['P', 0.6], // program 4
    ['P', 0.5], // program 5
    ['S', 0.3], // program 6, longshot
  ]
  return profiles.map(([style, level], i) => {
    const program = i + 1
    const entry: Entry = {
      horseId: UUID(),
      postPosition: program,
      programNumber: program,
      jockey: 'J. Rider',
      trainer: 'T. Ainer',
      weightCarriedLbs: 120,
      scratched: false,
    }
    const horse: Horse = {
      id: entry.horseId,
      name: `Horse ${program}`,
      age: 4,
      sex: 'colt',
      defaultTrainer: entry.trainer,
      defaultJockey: entry.jockey,
      runningStyle: style,
      silksColor: '#112233',
      provenance: 'manual',
      pastPerformances: [] as PastPerformance[],
    }
    return {
      entry,
      horse,
      ability: ability(program, style, level),
      priorTroubleFlags: [],
    }
  })
}

function fixtureRace(entries: Entry[]): Race {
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
    meetFactorsId: neutralMeet.id,
    entries,
    status: 'draft',
  }
}

function runSim(seed = 'deadbeef') {
  const entrants = fixtureEntrants()
  const race = fixtureRace(entrants.map((e) => e.entry))
  return simulate({ race, meet: neutralMeet, entrants, seed })
}

describe('simulate — AT-7 determinism (NFR-1)', () => {
  // The engine is pure; only the test fixture's raceId (from uuid()) varies
  // between runs. Strip it before comparing for true engine determinism.
  const stripId = (s: string) => s.replace(/"raceId":"[^"]*"/g, '"raceId":"X"')

  it('same seed ⇒ byte-identical RaceResult', () => {
    const a = stripId(JSON.stringify(runSim('deadbeef')))
    const b = stripId(JSON.stringify(runSim('deadbeef')))
    expect(a).toBe(b)
  })

  it('determinism holds for a different seed too', () => {
    const a1 = stripId(JSON.stringify(runSim('cafef00d')))
    const a2 = stripId(JSON.stringify(runSim('cafef00d')))
    expect(a1).toBe(a2)
  })
})

describe('simulate — AT-8 variance across seeds', () => {
  it('different seeds produce different official orders (favorite ≠ 100% win rate)', () => {
    const winners = new Set<number>()
    for (let i = 0; i < 30; i++) {
      const result = runSim(seedHex(i))
      winners.add(result.officialOrder[0]!)
    }
    // Over 30 distinct seeds, the winner should not be identical every time.
    expect(winners.size).toBeGreaterThan(1)
  })
})

describe('simulate — AT-15 position table completeness', () => {
  it('every tick records every horse', () => {
    const result = runSim()
    const nHorses = result.officialOrder.length
    expect(nHorses).toBe(6)
    expect(result.positionTable.length).toBeGreaterThan(0)
    for (const row of result.positionTable) {
      expect(row).toHaveLength(nHorses)
      for (const pos of row) {
        expect(pos.distanceCovered).toBeGreaterThanOrEqual(0)
        expect(pos.energyReserve).toBeGreaterThanOrEqual(0)
        expect(pos.energyReserve).toBeLessThanOrEqual(1.0001)
      }
    }
  })
})

describe('simulate — structural correctness (§7.5)', () => {
  const result = runSim()

  it('officialOrder is a strict permutation of all entrants (no dead heat)', () => {
    const sorted = [...result.officialOrder].sort((a, b) => a - b)
    expect(sorted).toEqual([1, 2, 3, 4, 5, 6])
    // Strict: no duplicates.
    expect(new Set(result.officialOrder).size).toBe(result.officialOrder.length)
  })

  it('margins[0] is 0 (winner has no margin) and lengths are non-negative', () => {
    expect(result.marginsLengths[0]).toBe(0)
    for (const m of result.marginsLengths) expect(m).toBeGreaterThanOrEqual(0)
  })

  it('finalTimeSec is plausible for a 6f race (~63–78s window)', () => {
    expect(result.finalTimeSec).toBeGreaterThanOrEqual(63)
    expect(result.finalTimeSec).toBeLessThanOrEqual(78)
  })

  it('event log is non-empty (gate break at minimum)', () => {
    expect(result.eventLog.length).toBeGreaterThan(0)
    expect(result.eventLog.some((e) => e.note === "They're off!")).toBe(true)
    expect(result.eventLog.some((e) => e.note === 'Wire!')).toBe(true)
  })

  it('fractional times are present and ordered', () => {
    expect(result.fractionalTimes.quarterSec).toBeGreaterThan(0)
    expect(result.fractionalTimes.halfSec).toBeGreaterThan(result.fractionalTimes.quarterSec)
    if (result.fractionalTimes.sixFurlongSec) {
      expect(result.fractionalTimes.sixFurlongSec).toBeGreaterThan(result.fractionalTimes.halfSec)
    }
  })

  it('seed is echoed in the result', () => {
    expect(result.seed).toBe('deadbeef')
  })
})

describe('simulate — favorite tends to win more often (AT-12 best-effort)', () => {
  it('the star (program 1) wins more often than the longshot (program 6)', () => {
    let starWins = 0
    let longshotWins = 0
    const N = 60
    for (let i = 0; i < N; i++) {
      const winner = runSim(seedHex(i + 100)).officialOrder[0]
      if (winner === 1) starWins++
      if (winner === 6) longshotWins++
    }
    // Best-effort calibration: the favorite should out-win the longshot.
    expect(starWins).toBeGreaterThan(longshotWins)
  })
})

/** Stable hex seed from an integer (deterministic test seeds). */
function seedHex(n: number): string {
  return (n * 2654435761 >>> 0).toString(16).padStart(8, '0')
}
