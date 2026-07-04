/**
 * TRS AI horse generator (PRD §5.6).
 *
 * Produces a Horse + 5–8 internally-consistent DRF-style PastPerformance
 * records, given race context + an ability archetype. All randomness flows
 * through the provided seeded `rng`, so identical context + rng state ⇒
 * identical horse (determinism, PRD §7.1).
 *
 * Consistency rules enforced (§5.6):
 *  - class movement ≤ 1 step between consecutive races (occasional exception)
 *  - fractional/final times from per-distance/class distributions, consistent
 *    with finish position and beaten lengths (1 length ≈ 0.17 s)
 *  - speed figure within ±3 of the §6.2-implied figure
 *  - running style consistent with call positions (E horse 1st–3rd at first
 *    call in ≥ 60% of records)
 *  - race dates spaced 14–60 days apart, most recent within 45 days of today
 *  - trip comments drawn from a library matching trouble flags
 * Generated records are provenance 'ai_generated' (§5.6).
 */

import type {
  AiGenerateContext,
  AiGeneratedHorse,
  GenerateAiHorse,
  Horse,
  PastPerformance,
  Rng,
  RunningStyle,
  ValidationIssue,
} from '@/contracts'
import {
  AI_ARCHETYPE_TARGET,
  CLASS_LEVEL,
  type ClassLevel,
} from '@/contracts/enums'
import {
  baseParFor,
  parTimeFor,
  parTables,
  timeBoundsFor,
  nearestDistance,
} from '@/data'
import { validatePastPerformance } from './validation'
import { lengthsToSeconds } from '@/core/math'

/**
 * Generate a valid UUIDv4 deterministically from the rng, so identical seed ⇒
 * identical IDs (determinism, PRD §7.1 / AT-7). Sets the v4 version (0x4) and
 * variant (0x8) bits so the result satisfies the `.uuid()` zod check.
 */
function seededUuid(rng: Rng): string {
  // 16 random bytes from 4 rng draws.
  const b = new Uint8Array(16)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, rng.int(0, 0xffffffff))
  dv.setUint32(4, rng.int(0, 0xffffffff))
  dv.setUint32(8, rng.int(0, 0xffffffff))
  dv.setUint32(12, rng.int(0, 0xffffffff))
  b[6] = (b[6]! & 0x0f) | 0x40 // version 4
  b[8] = (b[8]! & 0x3f) | 0x80 // variant 10
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ── name / connections libraries ───────────────────────────────────────────
const NAME_ADJ = [
  'Swift', 'Midnight', 'Crimson', 'Lucky', 'Royal', 'Silver', 'Golden',
  'Wild', 'Mighty', 'Silent', 'Flying', 'Bold', 'Iron', 'Stormy', 'Northern',
  'Lone', 'Derby', 'Express', 'Thunder', 'Starlight',
]
const NAME_NOUN = [
  'Thunder', 'Eagle', 'Falcon', 'Storm', 'Victory', 'Champion', 'Arrow',
  'Knight', 'Wind', 'Crown', 'Legacy', 'Spark', 'Comet', 'Ranger', 'King',
  'Bandit', 'Spirit', 'Quest', 'Glory', 'Dancer',
]
const SIRES = [
  'Curlin', 'Into Mischief', 'Tapit', 'Quality Road', 'Uncle Mo',
  'Nyquist', 'Gun Runner', 'Justify', 'Constitution', 'Medaglia d\'Oro',
]
const DAMS = [
  'Royal Lady', 'Midnight Bloom', 'Storm Cloud', 'Golden Grace',
  'Silver Lining', 'Northern Star', 'Swift River', 'Crimson Rose',
]
const TRAINERS = [
  'B. Baffert', 'T. Pletcher', 'C. Brown', 'S. Asmussen', 'B. Cox',
  'C. O\'Neill', 'D. Lukas', 'J. Sadler', 'M. Casse', 'W. Mott',
]
const JOCKEYS = [
  'I. Ortiz', 'J. Velazquez', 'F. Dettori', 'I. Ortiz Jr.', 'J. Rosario',
  'L. Saez', 'F. Prat', 'T. Gaffalione', 'M. Smith', 'R. Bejarano',
]
const TRACK_CODES = ['SA', 'CD', 'BEL', 'SAR', 'GP', 'DMR', 'OP', 'KEE']
const TRIP_COMMENTS: Record<string, string[]> = {
  none: ['Clear trip, ran well', 'Steadied early, finished strong', 'Tracked leaders throughout', 'Even effort'],
  bumped_start: ['Bumped at break, recovered', 'Crowded start, regrouped'],
  slow_break: ['Slow into stride, closed late', 'Broke poorly, made up ground'],
  wide_trip: ['Wide on both turns', 'Swung out in stretch'],
  pace_duel: ['Dueled early, held on', 'Pressed the pace throughout'],
  blocked: ['Blocked mid-stretch, found room late', 'Traffic trouble, got through'],
  checked: ['Checked on the turn', 'Had to steady behind rivals'],
  steadied: ['Steadied along the rail', 'Taken back to find room'],
}

/** Pick a trip comment from the library (seeded via rng for determinism). */
function pickComment(
  rng: AiGenerateContext['rng'],
  flags: string[],
  finishedFirst: boolean,
): string {
  const key = flags[0] ?? 'none'
  const pool = TRIP_COMMENTS[key] ?? TRIP_COMMENTS.none!
  return rng
    .pick(pool)
    .replace('finished strong', finishedFirst ? 'drew clear' : 'finished willingly')
}

function makeName(rng: AiGenerateContext['rng']): string {
  const adj = rng.pick(NAME_ADJ)
  const noun = rng.pick(NAME_NOUN)
  const name = `${adj} ${noun}`.slice(0, 18)
  return name
}

/** Subtract `days` from an ISO date, returning YYYY-MM-DD. */
function subtractDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

/** Adjust a class level by `delta` steps, clamped to the ordinal range. */
function shiftClass(cls: ClassLevel, delta: number): ClassLevel {
  const idx = CLASS_LEVEL.indexOf(cls)
  const next = Math.max(0, Math.min(CLASS_LEVEL.length - 1, idx + delta))
  return CLASS_LEVEL[next]!
}

// ── archetype → performance modifiers ─────────────────────────────────────
function archetypeAbility(arch: AiGenerateContext['archetype']): {
  finishBias: number[] // weighted finish positions (higher = better)
  timeAdj: number // seconds added (positive = slower)
  stylePool: RunningStyle[]
} {
  switch (arch) {
    case 'star':
      return {
        finishBias: [5, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1],
        timeAdj: -1.5,
        stylePool: ['E', 'E', 'EP', 'EP', 'P'],
      }
    case 'solid':
      return {
        finishBias: [3, 3, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1],
        timeAdj: 0,
        stylePool: ['E', 'EP', 'EP', 'P', 'P'],
      }
    case 'average':
      return {
        finishBias: [1, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1],
        timeAdj: 0.8,
        stylePool: ['EP', 'P', 'P', 'S', 'E'],
      }
    case 'longshot':
      return {
        finishBias: [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3],
        timeAdj: 2.2,
        stylePool: ['P', 'S', 'S', 'EP', 'P'],
      }
    case 'random':
    default:
      return {
        finishBias: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        timeAdj: 0,
        stylePool: ['E', 'EP', 'P', 'S'],
      }
  }
}

/** Compute the §6.2-implied speed figure for a given final time/class/variant. */
function impliedSpeedFigure(
  distance: number,
  cls: ClassLevel,
  finalTimeSec: number,
  trackVariant: number,
): number {
  const base = baseParFor(nearestDistance(distance), cls)
  const par = parTimeFor(nearestDistance(distance), cls)
  if (base === undefined || par === undefined) return 80
  const fig = base - parTables.constants.speedFigureSecondsPerPoint * (finalTimeSec - par) - trackVariant
  return Math.max(0, Math.min(130, Math.round(fig)))
}

/** Generate one consistent PastPerformance (§5.6). */
function generatePerformance(
  ctx: AiGenerateContext,
  style: RunningStyle,
  cls: ClassLevel,
  distance: number,
  raceDate: string,
  ability: ReturnType<typeof archetypeAbility>,
): PastPerformance {
  const { rng, surface } = ctx
  const distKey = nearestDistance(distance)
  const par = parTimeFor(distKey, cls) ?? 70

  // Field size 6–12.
  const fieldSize = rng.int(6, Math.min(12, 12))

  // Finish position weighted by archetype + a random draw.
  const finishPosition = Math.min(fieldSize, Math.max(1, weightedPick(rng, ability.finishBias) + 1))

  // Final time: normal around par + archetype adj + beaten-lengths penalty.
  const beatenLengths =
    finishPosition === 1 ? 0 : (finishPosition - 1) * rng.gaussian(1.4, 0.5)
  const finalTimeSec = clampNum(
    par + ability.timeAdj + rng.gaussian(0, 1.0) + lengthsToSeconds(Math.max(0, beatenLengths)),
    timeBoundsFor(distKey)?.[0] ?? par - 5,
    timeBoundsFor(distKey)?.[1] ?? par + 15,
  )

  // Fractional times: quarter ~22-23 (sprint) scaled, half ~2×quarter.
  const baseQ = distance <= 6.5 ? rng.gaussian(22.6, 0.4) : rng.gaussian(23.2, 0.4)
  const quarterSec = clampNum(baseQ, 20, 26)
  const halfSec = clampNum(quarterSec * 2 + rng.gaussian(0, 0.3), quarterSec + 20, finalTimeSec)
  const sixFurlongSec = distance >= 6 ? clampNum(halfSec + 12.5 + rng.gaussian(0, 0.3), halfSec, finalTimeSec) : undefined
  // Stretch time (final fraction) fills remaining.
  const stretchSec =
    distance > 8 && finalTimeSec - (sixFurlongSec ?? halfSec) > 5
      ? clampNum(finalTimeSec - rng.gaussian(12, 1), (sixFurlongSec ?? halfSec), finalTimeSec)
      : undefined

  // Call positions consistent with running style.
  const positions = styleConsistentCalls(rng, style, fieldSize, finishPosition)

  // Beaten lengths at calls scale down toward the finish.
  const beatenAtFinish = finishPosition === 1 ? 0 : Math.max(0, beatenLengths)
  const beatenAtStretch = Math.max(0, beatenAtFinish - rng.gaussian(0.3, 0.3))
  const beatenAtHalf = Math.max(0, beatenAtStretch - rng.gaussian(0.4, 0.4))
  const beatenAtQuarter = Math.max(0, beatenAtHalf - rng.gaussian(0.4, 0.4))

  const trackVariant = Math.round(clampNum(rng.gaussian(0, 5), -20, 20))
  const speedFigure = clampNum(
    impliedSpeedFigure(distance, cls, finalTimeSec, trackVariant) + rng.int(-3, 3),
    0,
    130,
  )

  // Trouble flags: occasional, archetype-weighted (longshots get more trouble).
  const troubleFlags = pickTrouble(rng, ctx.archetype)
  const trackCode = rng.pick(TRACK_CODES)

  return {
    id: seededUuid(rng),
    provenance: 'ai_generated',
    importedAt: ctx.todayIso,
    raceDate,
    trackCode,
    raceNumber: rng.int(1, 13),
    distanceFurlongs: distance,
    surface,
    trackCondition: surface === 'turf' ? rng.pick(['firm', 'good', 'yielding'] as const) : rng.pick(['fast', 'fast', 'good', 'muddy'] as const),
    classLevel: cls,
    fieldSize,
    weather: rng.pick(['clear', 'clear', 'clear', 'overcast'] as const),
    windDirection: rng.pick(['N', 'NW', 'S', 'E'] as const),
    windSpeedMph: Math.max(0, Math.round(rng.gaussian(6, 4))),
    trackVariant,
    postPosition: rng.int(1, fieldSize),
    saddleCloth: rng.int(1, fieldSize),
    weightCarriedLbs: rng.int(116, 126),
    morningLineOdds: undefined,
    finalOdds: undefined,
    callPositions: positions,
    beatenLengthsAtCalls: {
      quarter: round1(beatenAtQuarter),
      half: round1(beatenAtHalf),
      stretch: round1(beatenAtStretch),
      finish: round1(beatenAtFinish),
    },
    fractionalTimes: {
      quarterSec: round2(quarterSec),
      halfSec: round2(halfSec),
      ...(sixFurlongSec !== undefined ? { sixFurlongSec: round2(sixFurlongSec) } : {}),
      ...(stretchSec !== undefined ? { stretchSec: round2(stretchSec) } : {}),
    },
    finalTimeSec: round2(finalTimeSec),
    finishPosition,
    marginLengths: round1(beatenAtFinish),
    speedFigure,
    pacePar: {
      earlyPaceFig: style === 'E' || style === 'EP' ? 72 : 66,
      latePaceFig: style === 'S' || style === 'P' ? 74 : 70,
    },
    closingFractionSec: round2(Math.max(6, finalTimeSec * 0.18)),
    tripComment: pickComment(rng, troubleFlags, finishPosition === 1),
    troubleFlags,
  }
}

/** Weighted pick: choose index i with probability proportional to weights[i]. */
function weightedPick(rng: AiGenerateContext['rng'], weights: number[]): number {
  const total = weights.reduce((a, x) => a + x, 0)
  let r = rng.next() * total
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!
    if (r <= 0) return i
  }
  return weights.length - 1
}

/** Call positions consistent with the horse's running style (§5.6 rule). */
function styleConsistentCalls(
  rng: AiGenerateContext['rng'],
  style: RunningStyle,
  fieldSize: number,
  finishPosition: number,
): PastPerformance['callPositions'] {
  // For E/EP the quarter/half call should be 1st–3rd in most records.
  const earlyFront = style === 'E' || style === 'EP'
  const earlyCall = earlyFront
    ? Math.min(fieldSize, rng.int(1, 3))
    : Math.min(fieldSize, rng.int(Math.max(1, fieldSize - 3), fieldSize))
  const quarter = earlyCall
  const half = Math.max(1, Math.min(fieldSize, earlyCall + (earlyFront ? rng.int(-1, 1) : rng.int(-1, 0))))
  const stretch = Math.max(1, Math.min(fieldSize, finishPosition + rng.int(-1, 1)))
  return {
    start: Math.max(1, Math.min(fieldSize, quarter + rng.int(-1, 1))),
    quarter,
    half,
    stretch,
    finish: finishPosition,
  }
}

/** Occasionally assign 0–1 trouble flags; longshots a touch more. */
function pickTrouble(
  rng: AiGenerateContext['rng'],
  arch: AiGenerateContext['archetype'],
): PastPerformance['troubleFlags'] {
  const troubleChance = arch === 'longshot' ? 0.45 : arch === 'star' ? 0.15 : 0.3
  if (rng.next() > troubleChance) return []
  const flags: PastPerformance['troubleFlags'] = [
    rng.pick(['bumped_start', 'slow_break', 'wide_trip', 'blocked', 'checked', 'steadied', 'pace_duel'] as const),
  ]
  return flags
}

// ── small numeric helpers ──────────────────────────────────────────────────
function clampNum(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}
function round1(x: number): number {
  return Math.round(x * 10) / 10
}
function round2(x: number): number {
  return Math.round(x * 100) / 100
}

/**
 * Generate a fully consistent AI horse (PRD §5.6).
 * Deterministic given identical ctx (including rng state).
 */
export const generateAiHorse: GenerateAiHorse = (
  ctx: AiGenerateContext,
): AiGeneratedHorse => {
  const { rng, archetype, classLevel, distanceFurlongs } = ctx
  const ability = archetypeAbility(archetype)

  // Running style for the whole horse (consistent across records).
  const runningStyle = rng.pick(ability.stylePool)

  // Number of performances: 5–8, weighted toward 5–6.
  const count = weightedPick(rng, [4, 4, 2, 1]) + 5 // 5..8

  // Race dates spaced 14–60 days back from today, most recent within 45 days.
  const dates: string[] = []
  let cursor = subtractDays(ctx.todayIso, rng.int(7, 45)) // most recent
  dates.push(cursor)
  for (let i = 1; i < count; i++) {
    cursor = subtractDays(cursor, rng.int(14, 60))
    dates.push(cursor)
  }
  dates.sort() // chronological

  // Build performances, walking class level ±1 step from the target.
  let cls = classLevel
  // Start the oldest record at or near the target class.
  const performances: PastPerformance[] = []
  for (let i = 0; i < count; i++) {
    const dist = distanceFurlongs + (rng.next() < 0.15 ? rng.pick([-1, 1]) : 0)
    const distClamped = Math.max(4.5, Math.min(12, dist))
    const pp = generatePerformance(ctx, runningStyle, cls, distClamped, dates[i]!, ability)
    performances.push(pp)
    // Class movement ≤ 1 step toward target for the next (more recent) race.
    if (rng.next() < 0.85) {
      if (CLASS_LEVEL.indexOf(cls) < CLASS_LEVEL.indexOf(classLevel)) {
        cls = shiftClass(cls, 1)
      } else if (CLASS_LEVEL.indexOf(cls) > CLASS_LEVEL.indexOf(classLevel)) {
        cls = shiftClass(cls, -1)
      } else {
        cls = shiftClass(cls, rng.pick([-1, 0, 0, 1]))
      }
    }
  }

  const horse: Horse = {
    id: seededUuid(rng),
    name: makeName(rng),
    age: rng.int(3, 8),
    sex: rng.pick(['colt', 'colt', 'filly', 'gelding', 'horse', 'mare'] as const),
    sire: rng.pick(SIRES),
    dam: rng.pick(DAMS),
    owner: undefined,
    defaultTrainer: rng.pick(TRAINERS),
    defaultJockey: rng.pick(JOCKEYS),
    runningStyle,
    notes: undefined,
    silksColor: AI_SILKS[rng.int(0, AI_SILKS.length - 1)]!,
    provenance: 'ai_generated',
    pastPerformances: performances,
  }

  // Re-validate each PP; collect non-blocking warnings.
  const warnings: ValidationIssue[] = []
  for (let i = 0; i < performances.length; i++) {
    const res = validatePastPerformance(performances[i])
    for (const iss of res.issues) {
      if (iss.severity === 'error') {
        warnings.push({ ...iss, field: `pastPerformances[${i}].${iss.field}` })
      }
    }
  }

  // Sanity: the archetype's target pWin band is informational; we don't force
  // it here (handicapping does that). Keep the AI_ARCHETYPE_TARGET import live.
  void AI_ARCHETYPE_TARGET

  return { horse, warnings }
}

const AI_SILKS = [
  '#e63946', '#1d3557', '#2a9d8f', '#e9c46a', '#f4a261', '#264653',
  '#6a4c93', '#1982c4', '#8ac926', '#b5179e',
]
