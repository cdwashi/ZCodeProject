// Validates that every zod schema in contracts/ parses a well-formed fixture
// and rejects a malformed one. Guards Phase-1+ squads against contract drift.
import { describe, it, expect } from 'vitest'
import {
  horseSchema,
  pastPerformanceSchema,
  currentMeetFactorsSchema,
  raceSchema,
  poolSettingsSchema,
  betSchema,
  raceResultSchema,
} from './schemas'
import {
  CLASS_LEVEL_ORDER,
  RUNNING_STYLE_LABEL,
  BET_TYPE_LABEL,
} from './enums'

const UUID = '00000000-0000-4000-8000-000000000001'

describe('enums', () => {
  it('class level order is monotonic low→high', () => {
    const ranks = Object.values(CLASS_LEVEL_ORDER)
    const sorted = [...ranks].sort((a, b) => a - b)
    expect(ranks).toEqual(sorted)
    expect(CLASS_LEVEL_ORDER.maiden_claiming).toBe(0)
    expect(CLASS_LEVEL_ORDER.stakes_graded_1).toBe(8)
  })

  it('labels every running style and bet type', () => {
    expect(Object.keys(RUNNING_STYLE_LABEL)).toHaveLength(4)
    expect(Object.keys(BET_TYPE_LABEL)).toHaveLength(9)
    // Exacta must carry the Perfecta alias per FR-5.3 / AT-10.
    expect(BET_TYPE_LABEL.exacta).toBe('Exacta (Perfecta)')
    expect(BET_TYPE_LABEL.exacta_box).toBe('Exacta (Perfecta) Box')
  })
})

describe('schemas parse valid fixtures', () => {
  it('parses a minimal valid past performance', () => {
    const pp = pastPerformanceSchema.parse({
      id: UUID,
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
    })
    expect(pp.troubleFlags).toEqual([]) // default applied
  })

  it('parses a full horse with nested performances', () => {
    const horse = horseSchema.parse({
      id: UUID,
      name: 'Test Runner',
      age: 4,
      sex: 'colt',
      defaultTrainer: 'T. Ainer',
      defaultJockey: 'J. Rider',
      runningStyle: 'E',
      silksColor: '#1a2b3c',
      provenance: 'manual',
      pastPerformances: [],
    })
    expect(horse.pastPerformances).toEqual([])
  })

  it('parses the neutral meet factors shape (8-post bias array)', () => {
    const meet = currentMeetFactorsSchema.parse({
      id: UUID,
      meetName: 'Neutral meet',
      trackCode: 'NEU',
      postBias: { byPost: [1, 1, 1, 1, 1, 1, 1, 1] },
      surfaceBias: { frontRunner: 1, closer: 1 },
    })
    expect(meet.postBias.byPost).toHaveLength(8)
    expect(meet.windEffectStrength).toBe(0.3) // default
  })

  it('parses a race with 4 entries and pool settings defaults', () => {
    const entry = {
      horseId: UUID,
      postPosition: 1,
      programNumber: 1,
      jockey: 'J',
      trainer: 'T',
      weightCarriedLbs: 120,
    }
    const race = raceSchema.parse({
      id: UUID,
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
      meetFactorsId: UUID,
      entries: [entry, { ...entry, postPosition: 2, programNumber: 2 }, { ...entry, postPosition: 3, programNumber: 3 }, { ...entry, postPosition: 4, programNumber: 4 }],
    })
    expect(race.status).toBe('draft')
    expect(race.entries).toHaveLength(4)

    const settings = poolSettingsSchema.parse({})
    expect(settings.takeout.winPlaceShow).toBeCloseTo(0.17)
    expect(settings.takeout.trifecta).toBeCloseTo(0.25)
    expect(settings.minimumPayoutPer2).toBeCloseTo(2.2)
  })

  it('parses a bet and a race result', () => {
    const bet = betSchema.parse({
      id: UUID,
      type: 'trifecta',
      selections: [3, 1, 7],
      combinations: 1,
      totalCost: 2,
    })
    expect(bet.costPer2).toBe(2)

    const result = raceResultSchema.parse({
      raceId: UUID,
      seed: 'deadbeef',
      officialOrder: [3, 1, 7, 2],
      marginsLengths: [0, 1.5, 2.25, 4],
      finalTimeSec: 70.2,
      fractionalTimes: { quarterSec: 22.4, halfSec: 45.6, sixFurlongSec: 58.1 },
      eventLog: [],
      positionTable: [],
      payouts: { win: [], place: [], show: [], exacta: [], quinella: [], trifecta: [] },
    })
    expect(result.officialOrder).toHaveLength(4)
  })
})

describe('schemas reject invalid fixtures', () => {
  it('rejects a horse name longer than 18 chars', () => {
    expect(() =>
      horseSchema.parse({
        id: UUID,
        name: 'x'.repeat(19),
        age: 4,
        sex: 'colt',
        defaultTrainer: 'T',
        defaultJockey: 'J',
        runningStyle: 'E',
        silksColor: '#000000',
        provenance: 'manual',
        pastPerformances: [],
      }),
    ).toThrow()
  })

  it('rejects a post-bias array of wrong length', () => {
    expect(() =>
      currentMeetFactorsSchema.parse({
        id: UUID,
        meetName: 'x',
        trackCode: 'x',
        postBias: { byPost: [1, 1, 1] }, // must be 8
        surfaceBias: { frontRunner: 1, closer: 1 },
      }),
    ).toThrow()
  })

  it('rejects a race with only 3 entries (< 4 minimum)', () => {
    const e = { horseId: UUID, postPosition: 1, programNumber: 1, jockey: 'J', trainer: 'T', weightCarriedLbs: 120 }
    expect(() =>
      raceSchema.parse({
        id: UUID,
        name: 'x',
        trackCode: 'SA',
        surface: 'dirt',
        distanceFurlongs: 6,
        condition: 'fast',
        classLevel: 'allowance',
        weather: 'clear',
        windDirection: 'N',
        windSpeedMph: 0,
        date: '2026-07-01',
        meetFactorsId: UUID,
        entries: [e, { ...e, postPosition: 2 }, { ...e, postPosition: 3 }],
      }),
    ).toThrow()
  })

  it('rejects an out-of-range takeout', () => {
    expect(() =>
      poolSettingsSchema.parse({
        takeout: { winPlaceShow: 0.5, exacta: 0.2, quinella: 0.2, trifecta: 0.25 },
      }),
    ).toThrow()
  })
})
