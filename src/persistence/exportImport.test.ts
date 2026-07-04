import { describe, it, expect } from 'vitest'
import { v4 as uuid } from 'uuid'
import {
  serializeProject,
  exportToJson,
  importFromJson,
  checkReferentialIntegrity,
} from './exportImport'
import { createProject } from './repo'
import { neutralMeet } from '@/data'
import type { Project, Horse, Race, PastPerformance, Bet } from '@/contracts'

const UUID = () => uuid()

/** Build a valid project with N AI horses + a 4-entry race for round-trip tests. */
function fixtureProject(opts?: { aiHorses?: number }): Project {
  const base = createProject('Test Project')
  const today = new Date().toISOString().slice(0, 10)

  const mkPp = (provenance: 'manual' | 'ai_generated'): PastPerformance => ({
    id: UUID(),
    provenance,
    importedAt: today,
    raceDate: '2026-06-01',
    trackCode: 'SA',
    raceNumber: 1,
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
  })

  const n = opts?.aiHorses ?? 4
  const horses: Horse[] = []
  for (let i = 0; i < n; i++) {
    horses.push({
      id: UUID(),
      name: `Horse ${i + 1}`,
      age: 4,
      sex: 'colt',
      defaultTrainer: 'T. Ainer',
      defaultJockey: 'J. Rider',
      runningStyle: i % 2 === 0 ? 'E' : 'S',
      silksColor: '#112233',
      provenance: 'ai_generated',
      pastPerformances: [mkPp('ai_generated'), mkPp('ai_generated'), mkPp('ai_generated'), mkPp('ai_generated'), mkPp('ai_generated')],
    })
  }

  const race: Race = {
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
    meetFactorsId: base.meetFactors[0]!.id, // neutral meet id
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

  return { ...base, horses, races: [race] }
}

describe('serializeProject / exportToJson', () => {
  it('wraps a project in the 1.0 envelope and refreshes updatedAt', () => {
    const p = createProject('P')
    const env = serializeProject(p)
    expect(env.formatVersion).toBe('1.0')
    expect(env.exportedAt).toBeTruthy()
    expect(env.project.id).toBe(p.id)
  })

  it('produces parseable JSON', () => {
    const json = exportToJson(createProject('P'))
    expect(() => JSON.parse(json)).not.toThrow()
  })
})

describe('importFromJson — happy path (PRD §10, AT-15)', () => {
  it('round-trips a valid project losslessly', () => {
    const original = fixtureProject()
    const json = exportToJson(original)
    const result = importFromJson(json)
    expect(result.ok).toBe(true)
    expect(result.project!.horses).toHaveLength(4)
    expect(result.project!.name).toBe(original.name)
    // Deep structural equality (ids, nested performances, races).
    expect(result.project!.horses[0]!.id).toBe(original.horses[0]!.id)
    expect(result.project!.races[0]!.entries).toHaveLength(4)
  })

  it('preserves ai_generated provenance through round-trip (§10)', () => {
    const p = fixtureProject()
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(true)
    expect(result.project!.horses.every((h) => h.provenance === 'ai_generated')).toBe(true)
    expect(
      result.project!.horses[0]!.pastPerformances.every(
        (pp) => pp.provenance === 'ai_generated',
      ),
    ).toBe(true)
  })

  it('neutral meet survives round-trip', () => {
    const p = createProject('P')
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(true)
    expect(result.project!.meetFactors[0]!.meetName).toBe(neutralMeet.meetName)
    expect(result.project!.meetFactors[0]!.postBias.byPost).toHaveLength(8)
  })
})

describe('importFromJson — rejection cases (NFR-5)', () => {
  it('rejects malformed JSON', () => {
    const result = importFromJson('{ this is not json')
    expect(result.ok).toBe(false)
    expect(result.issues.some((i) => /not valid JSON/.test(i.message))).toBe(true)
  })

  it('rejects an unsupported formatVersion', () => {
    const p = createProject('P')
    const env = serializeProject(p)
    const wrong = JSON.parse(JSON.stringify(env))
    wrong.formatVersion = '2.0'
    const result = importFromJson(JSON.stringify(wrong))
    expect(result.ok).toBe(false)
    expect(result.issues.some((i) => i.field === 'formatVersion')).toBe(true)
  })

  it('rejects a dangling Entry.horseId (referential integrity)', () => {
    const p = fixtureProject()
    // Corrupt: point an entry at a valid-but-absent horse uuid.
    p.races[0]!.entries[0]!.horseId = '00000000-0000-4000-8000-000000000099'
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(false)
    expect(
      result.issues.some((i) => /not in project\.horses/.test(i.message)),
    ).toBe(true)
  })

  it('rejects a Race.meetFactorsId not in project.meetFactors', () => {
    const p = fixtureProject()
    p.races[0]!.meetFactorsId = '00000000-0000-4000-8000-000000000099'
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(false)
    expect(
      result.issues.some((i) => /not in project\.meetFactors/.test(i.message)),
    ).toBe(true)
  })

  it('rejects a Bet on a program number not in any race', () => {
    const p = fixtureProject()
    const bet: Bet = {
      id: UUID(),
      type: 'win',
      selections: [99], // no horse has program 99
      costPer2: 2,
      combinations: 1,
      totalCost: 2,
    }
    p.bets = [bet]
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(false)
    expect(
      result.issues.some((i) => /does not appear in any race entry/.test(i.message)),
    ).toBe(true)
  })

  it('rejects a Result.raceId not in project.races', () => {
    const p = fixtureProject()
    p.results = [
      {
        raceId: '00000000-0000-4000-8000-000000000099',
        seed: 'deadbeef',
        officialOrder: [1, 2, 3, 4],
        marginsLengths: [0, 1, 2, 3],
        finalTimeSec: 70.2,
        fractionalTimes: { quarterSec: 22.4, halfSec: 45.6, sixFurlongSec: 58.1 },
        eventLog: [],
        positionTable: [],
        payouts: { win: [], place: [], show: [], exacta: [], quinella: [], trifecta: [] },
        betSettlements: [],
      },
    ]
    const result = importFromJson(exportToJson(p))
    expect(result.ok).toBe(false)
    expect(
      result.issues.some((i) => /not in project\.races/.test(i.message)),
    ).toBe(true)
  })
})

describe('checkReferentialIntegrity (isolated)', () => {
  it('returns no issues for a clean fixture', () => {
    expect(checkReferentialIntegrity(fixtureProject())).toEqual([])
  })
})
