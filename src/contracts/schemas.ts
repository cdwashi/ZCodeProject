/**
 * TRS domain schemas — PRD §5.2–5.7.
 *
 * Every entity has both a zod schema (for validation on import, CSV, and
 * persistence boundaries) and an inferred TS type (for in-app use). All IDs
 * are UUIDv4 strings; all dates are ISO-8601 (`YYYY-MM-DD`).
 *
 * Required vs optional fields match the PRD (**R** = required). Numeric ranges
 * are enforced here so every consumer trusts the shape after validation.
 */

import { z } from 'zod'
import {
  surfaceSchema,
  conditionSchema,
  sexSchema,
  runningStyleSchema,
  classLevelSchema,
  provenanceSchema,
  windDirectionSchema,
  raceStatusSchema,
  weatherSchema,
  troubleFlagSchema,
  simEventTypeSchema,
} from './enums'

// ── shared primitives ──────────────────────────────────────────────────────
const id = z.string().uuid()
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected ISO date YYYY-MM-DD')
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected #rrggbb')

// ── §5.2 Horse ─────────────────────────────────────────────────────────────
// Forward reference resolved below via z.lazy.
export const horseSchema: z.ZodType<Horse> = z.object({
  id,
  name: z.string().min(1).max(18),
  age: z.number().int().min(2).max(10),
  sex: sexSchema,
  sire: z.string().optional(),
  dam: z.string().optional(),
  owner: z.string().optional(),
  defaultTrainer: z.string(),
  defaultJockey: z.string(),
  runningStyle: runningStyleSchema,
  notes: z.string().optional(),
  silksColor: hexColor,
  provenance: provenanceSchema,
  pastPerformances: z.array(z.lazy(() => pastPerformanceSchema)).default([]),
})
export type Horse = {
  id: string
  name: string
  age: number
  sex: import('./enums').Sex
  sire?: string
  dam?: string
  owner?: string
  defaultTrainer: string
  defaultJockey: string
  runningStyle: import('./enums').RunningStyle
  notes?: string
  silksColor: string
  provenance: import('./enums').Provenance
  pastPerformances: PastPerformance[]
}

// ── §5.3 PastPerformance ───────────────────────────────────────────────────
const callPositionsSchema = z.object({
  start: z.number().int().min(1).max(14),
  quarter: z.number().int().min(1).max(14),
  half: z.number().int().min(1).max(14),
  stretch: z.number().int().min(1).max(14),
  finish: z.number().int().min(1).max(14),
})
export type CallPositions = z.infer<typeof callPositionsSchema>

const beatenLengthsAtCallsSchema = z.object({
  quarter: z.number().min(0).optional(),
  half: z.number().min(0).optional(),
  stretch: z.number().min(0).optional(),
  finish: z.number().min(0),
})
export type BeatenLengthsAtCalls = z.infer<typeof beatenLengthsAtCallsSchema>

const fractionalTimesSchema = z.object({
  quarterSec: z.number().positive(),
  halfSec: z.number().positive(),
  sixFurlongSec: z.number().positive().optional(),
  stretchSec: z.number().positive().optional(),
})
export type FractionalTimes = z.infer<typeof fractionalTimesSchema>

const paceParSchema = z.object({
  earlyPaceFig: z.number().int(),
  latePaceFig: z.number().int(),
})
export type PacePar = z.infer<typeof paceParSchema>

export const pastPerformanceSchema = z.object({
  id,
  provenance: provenanceSchema,
  importedAt: isoDate,

  // race metadata
  raceDate: isoDate,
  trackCode: z.string().min(1),
  raceNumber: z.number().int().min(1).max(13),
  distanceFurlongs: z.number().min(4).max(14),
  surface: surfaceSchema,
  trackCondition: conditionSchema,
  classLevel: classLevelSchema,
  purse: z.number().int().nonnegative().optional(),
  fieldSize: z.number().int().min(4).max(14),
  weather: weatherSchema.optional(),
  windDirection: windDirectionSchema.optional(),
  windSpeedMph: z.number().nonnegative().optional(),
  trackVariant: z.number().int().min(-20).max(20),

  // entry metadata
  postPosition: z.number().int().min(1).max(14),
  saddleCloth: z.number().int().min(1).optional(),
  weightCarriedLbs: z.number().int().min(108).max(130),
  equipment: z.string().optional(),
  medication: z.string().optional(),
  morningLineOdds: z.string().optional(),
  finalOdds: z.number().nonnegative().optional(),

  // performance data
  callPositions: callPositionsSchema,
  beatenLengthsAtCalls: beatenLengthsAtCallsSchema,
  fractionalTimes: fractionalTimesSchema,
  finalTimeSec: z.number().positive(),
  finishPosition: z.number().int().min(1).max(14),
  marginLengths: z.number().min(0),
  speedFigure: z.number().int().min(0).max(130).optional(),
  pacePar: paceParSchema.optional(),
  closingFractionSec: z.number().positive().optional(),
  tripComment: z.string().max(120).optional(),
  troubleFlags: z.array(troubleFlagSchema).default([]),
})
export type PastPerformance = z.infer<typeof pastPerformanceSchema>

// ── §5.4 CurrentMeetFactors ────────────────────────────────────────────────
const jockeyFormSchema = z.object({
  name: z.string(),
  starts: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  hotColdFactor: z.number().min(0.85).max(1.15),
})
export type JockeyForm = z.infer<typeof jockeyFormSchema>

const trainerFormSchema = jockeyFormSchema
export type TrainerForm = z.infer<typeof trainerFormSchema>

const distanceSurfaceTrendSchema = z.object({
  distanceFurlongs: z.number(),
  surface: surfaceSchema,
  note: z.string(),
  styleBias: z.number(),
})
export type DistanceSurfaceTrend = z.infer<typeof distanceSurfaceTrendSchema>

export const currentMeetFactorsSchema = z.object({
  id,
  meetName: z.string(),
  trackCode: z.string(),
  postBias: z.object({
    byPost: z.array(z.number().min(0.85).max(1.15)).length(8),
  }),
  favoredWindDirection: windDirectionSchema.optional(),
  windEffectStrength: z.number().min(0).max(1).default(0.3),
  surfaceBias: z.object({
    frontRunner: z.number().min(0.85).max(1.15),
    closer: z.number().min(0.85).max(1.15),
  }),
  jockeyForm: z.array(jockeyFormSchema).default([]),
  trainerForm: z.array(trainerFormSchema).default([]),
  distanceSurfaceTrends: z.array(distanceSurfaceTrendSchema).default([]),
})
export type CurrentMeetFactors = z.infer<typeof currentMeetFactorsSchema>

// ── §5.7 Race, Entry, PoolSettings, Bet, RaceResult ───────────────────────
export const entrySchema = z.object({
  horseId: id,
  postPosition: z.number().int().min(1).max(8),
  programNumber: z.number().int().min(1),
  jockey: z.string(),
  trainer: z.string(),
  weightCarriedLbs: z.number().int().min(108).max(130),
  scratched: z.boolean().default(false),
})
export type Entry = z.infer<typeof entrySchema>

export const raceSchema = z.object({
  id,
  name: z.string(),
  trackCode: z.string(),
  surface: surfaceSchema,
  distanceFurlongs: z.number().min(4.5).max(12).step(0.5),
  condition: conditionSchema,
  classLevel: classLevelSchema,
  purse: z.number().int().nonnegative().optional(),
  weather: weatherSchema,
  windDirection: windDirectionSchema,
  windSpeedMph: z.number().min(0),
  date: isoDate,
  meetFactorsId: id,
  entries: z.array(entrySchema).min(4).max(8),
  status: raceStatusSchema.default('draft'),
})
export type Race = z.infer<typeof raceSchema>

const DEFAULT_TAKEOUT = {
  winPlaceShow: 0.17,
  exacta: 0.2,
  quinella: 0.2,
  trifecta: 0.25,
} as const

export const poolSettingsSchema = z
  .object({
    takeout: z
      .object({
        winPlaceShow: z.number().min(0.1).max(0.3).default(0.17),
        exacta: z.number().min(0.1).max(0.3).default(0.2),
        quinella: z.number().min(0.1).max(0.3).default(0.2),
        trifecta: z.number().min(0.1).max(0.3).default(0.25),
      })
      .default(DEFAULT_TAKEOUT),
    publicPoolScale: z.number().int().positive().default(100000),
    marketNoiseSigma: z.number().min(0).default(0.15),
    breakageDenomination: z.number().default(0.1), // per $1; v1 fixed
    minimumPayoutPer2: z.number().default(2.2), // v1 fixed
  })
  .default({
    takeout: DEFAULT_TAKEOUT,
    publicPoolScale: 100000,
    marketNoiseSigma: 0.15,
    breakageDenomination: 0.1,
    minimumPayoutPer2: 2.2,
  })
export type PoolSettings = z.infer<typeof poolSettingsSchema>

export const betSchema = z.object({
  id,
  type: z.enum([
    'win', 'place', 'show',
    'exacta', 'exacta_box',
    'quinella',
    'trifecta', 'trifecta_box', 'trifecta_key',
  ]),
  selections: z.array(z.number().int().positive()), // program numbers
  costPer2: z.number().default(2),
  combinations: z.number().int().positive(),
  totalCost: z.number().positive(),
})
export type Bet = z.infer<typeof betSchema>

// ── simulation outputs (§7.4 / §7.5) ───────────────────────────────────────
export const simEventSchema = z.object({
  tick: z.number().int().nonnegative(),
  timeSec: z.number().nonnegative(),
  horseProgram: z.number().int().positive().optional(), // omitted for phase events
  type: simEventTypeSchema,
  magnitude: z.number().default(0),
  note: z.string(),
})
export type SimEvent = z.infer<typeof simEventSchema>

/** One horse's state at one tick — the position table that drives replay. */
export const tickPositionSchema = z.object({
  tick: z.number().int().nonnegative(),
  timeSec: z.number().nonnegative(),
  horseProgram: z.number().int().positive(),
  distanceCovered: z.number().nonnegative(),
  lane: z.number().min(1).max(8), // continuous 1–8
  velocity: z.number().nonnegative(),
  acceleration: z.number(),
  energyReserve: z.number().min(0).max(1),
  gapAhead: z.number(), // lengths; can be negative if ahead
  flags: z.array(z.string()).default([]),
})
export type TickPosition = z.infer<typeof tickPositionSchema>

// ── payouts (§8.3 / §8.4) ──────────────────────────────────────────────────
/** $2 payout for a winning combination. `combination` = program numbers. */
export const payoutEntrySchema = z.object({
  pool: z.enum(['win', 'place', 'show', 'exacta', 'quinella', 'trifecta']),
  combination: z.array(z.number().int().positive()),
  payoutPer2: z.number().nonnegative(),
  note: z.string().optional(), // e.g. "minus pool (synthetic)"
})
export type PayoutEntry = z.infer<typeof payoutEntrySchema>

export const payoutTableSchema = z.object({
  win: z.array(payoutEntrySchema),
  place: z.array(payoutEntrySchema),
  show: z.array(payoutEntrySchema),
  exacta: z.array(payoutEntrySchema),
  quinella: z.array(payoutEntrySchema),
  trifecta: z.array(payoutEntrySchema),
})
export type PayoutTable = z.infer<typeof payoutTableSchema>

export const betSettlementSchema = z.object({
  betId: id,
  result: z.enum(['win', 'lose', 'refund']),
  stake: z.number().positive(),
  returnAmount: z.number().nonnegative(),
  net: z.number(), // returnAmount - stake
  note: z.string().optional(),
})
export type BetSettlement = z.infer<typeof betSettlementSchema>

export const raceResultSchema = z.object({
  raceId: id,
  seed: z.string(),
  officialOrder: z.array(z.number().int().positive()), // program numbers, strict
  marginsLengths: z.array(z.number().nonnegative()),
  finalTimeSec: z.number().positive(),
  fractionalTimes: fractionalTimesSchema,
  eventLog: z.array(simEventSchema),
  positionTable: z.array(z.array(tickPositionSchema)), // [tick][horse]
  payouts: payoutTableSchema,
  betSettlements: z.array(betSettlementSchema).default([]),
})
export type RaceResult = z.infer<typeof raceResultSchema>

// ── §5.4 surface bias helper type for UI ───────────────────────────────────
export const surfaceBiasSchema = z.object({
  frontRunner: z.number().min(0.85).max(1.15),
  closer: z.number().min(0.85).max(1.15),
})
export type SurfaceBias = z.infer<typeof surfaceBiasSchema>

// ── §10 Project + ExportFile (persistence envelope) ────────────────────────
export const projectSchema = z.object({
  id,
  name: z.string().min(1),
  horses: z.array(horseSchema).default([]),
  races: z.array(raceSchema).default([]),
  meetFactors: z.array(currentMeetFactorsSchema).default([]),
  poolSettings: poolSettingsSchema, // carries its own default; field may be omitted
  bets: z.array(betSchema).default([]),
  results: z.array(raceResultSchema).default([]),
  createdAt: isoDate,
  updatedAt: isoDate,
})
export type Project = z.infer<typeof projectSchema>

export const exportFileSchema = z.object({
  formatVersion: z.literal('1.0'),
  exportedAt: z.string(),
  project: projectSchema,
})
export type ExportFile = z.infer<typeof exportFileSchema>
