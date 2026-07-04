/**
 * TRS frozen engine interfaces — PRD §6–§9.
 *
 * This file is the SEAM between the back-end logic (core/ingestion/handicapping/
 * simulation/parimutuel) and the front end (state machine, UI, rendering).
 * All squads implement against these signatures; changing a signature here
 * requires updating every consumer, so treat edits as breaking.
 *
 * Design rules baked in:
 *  - Every engine function is PURE: same inputs ⇒ same outputs, no I/O, no
 *    wall-clock. The only randomness enters via an explicit seeded RNG (§7.1).
 *  - Determinism (NFR-1): the race seed drives simulation+events; a separate
 *    market seed drives pool generation. Both are 32-bit hex strings.
 *  - Reason codes & confidence travel with every prediction (§6.6, AT-3).
 *  - No silent fabrication (§6.6, AT-4): imputed values are flagged.
 */

import type { z } from 'zod'
import type {
  Horse,
  PastPerformance,
  CurrentMeetFactors,
  Race,
  Entry,
  PoolSettings,
  Bet,
  RaceResult,
  Project,
  ExportFile,
} from './schemas'
import type {
  Surface,
  ClassLevel,
  RunningStyle,
  PoolType,
  AiArchetype,
} from './enums'

// ──────────────────────────────────────────────────────────────────────────
// 1. CORE — RNG & math (PRD §7.1, §6.6)
// ──────────────────────────────────────────────────────────────────────────
/**
 * A deterministic 32-bit PRNG (mulberry32). The same seed must produce the
 * identical sequence across sessions and machines (AT-7 / AT-15).
 * Returns floats in [0, 1). Sub-streams fork deterministically via `fork`.
 */
export interface Rng {
  /** Next float in [0, 1). */
  next(): number
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number
  /** Single standard-normal draw via Box–Muller (seeded). */
  gaussian(mean?: number, sigma?: number): number
  /** Pick one element uniformly (uses internal state). */
  pick<T>(items: readonly T[]): T
  /** Fork a new independent RNG whose future draws don't advance this one. */
  fork(label: string): Rng
  /** Current 32-bit state (for debugging / reproducibility reports). */
  readonly state: number
}

/** Construct an Rng from a 32-bit hex seed string (e.g. "deadbeef"). */
export type CreateRng = (seed: string) => Rng

/** Generate a fresh random 32-bit hex seed (uses crypto when available). */
export type GenerateSeed = () => string

// ──────────────────────────────────────────────────────────────────────────
// 2. INGESTION (PRD §5.5, §5.6)
// ──────────────────────────────────────────────────────────────────────────
/** One validation problem tied to a row + field (CSV/import boundary). */
export interface ValidationIssue {
  row: number // 1-indexed for CSV; 0 for single-record context
  field: string // dot-path, e.g. "fractionalTimes.quarterSec"
  message: string
  severity: 'error' | 'warning'
}

export interface ValidationResult<T> {
  ok: boolean
  value?: T
  issues: ValidationIssue[]
}

/** Validate a single PastPerformance record (§5.5 rules + edge cases E1–E5). */
export type ValidatePastPerformance = (
  pp: unknown,
) => ValidationResult<PastPerformance>

export interface CsvImportRow {
  rowNumber: number
  raw: Record<string, string>
}

export interface CsvImportReport {
  valid: PastPerformance[]
  /** Map of horseName → validated performances for that horse. */
  byHorse: Map<string, PastPerformance[]>
  issues: ValidationIssue[]
}

/** Parse + validate CSV text into horses' performances (§5.5). */
export type ImportCsv = (csvText: string) => CsvImportReport

/** AI horse generation context (§5.6). */
export interface AiGenerateContext {
  surface: Surface
  distanceFurlongs: number
  classLevel: ClassLevel
  archetype: AiArchetype
  rng: Rng
  todayIso: string // anchor for race-date spacing
}

/** A freshly generated AI horse with ≥5 consistent performances (§5.6). */
export interface AiGeneratedHorse {
  horse: Horse
  warnings: ValidationIssue[]
}

export type GenerateAiHorse = (ctx: AiGenerateContext) => AiGeneratedHorse

// ──────────────────────────────────────────────────────────────────────────
// 3. HANDICAPPING (PRD §6)
// ──────────────────────────────────────────────────────────────────────────
/** A single handicapping component's contribution for one horse. */
export interface ComponentScore {
  /** Component key A–E. */
  component: 'A' | 'B' | 'C' | 'D' | 'E'
  /** 0–100, field-normalized where relevant. */
  score: number
  /** Top positive contributor (human-readable). */
  positive: string
  /** Top negative contributor (human-readable). */
  negative: string
  /** Whether any input value was imputed (e.g. computed speed figure). */
  imputed: boolean
}

/** Confidence deduction explaining why confidence < 100 (§6.6, AT-4). */
export interface ConfidenceDeduction {
  reason: string
  points: number
}

export interface HandicapForHorse {
  /** Program number in this race. */
  programNumber: number
  horseId: string
  components: ComponentScore[]
  /** Blended composite rating R_i (§6.6, before softmax). */
  compositeRating: number
  /** Canonical win probability (70/30 blend, §6.6). */
  pWin: number
  pPlace: number
  pShow: number
  /** Full top-3 finish distribution via Harville. */
  pFirst: number
  pSecond: number
  pThird: number
  /** Decimal-to-1 fair odds (1/pWin − 1). */
  fairOddsDecimal: number
  /** Nearest standard fractional odds, e.g. "5-2". */
  fairOddsFraction: string
  /** Most-likely finish position (1-indexed). */
  projectedFinish: number
  /** 0–100 (§6.6). */
  confidence: number
  confidenceDeductions: ConfidenceDeduction[]
  /** 2–5 human-readable reason codes. */
  reasonCodes: string[]
  warnings: string[]
}

export interface HandicapOutput {
  raceId: string
  perHorse: HandicapForHorse[]
  /** Mean of entrant confidences. */
  fieldConfidence: number
  /** Fixed blend weights, echoed for the "How the model works" page (AT-6). */
  weights: Record<'A' | 'B' | 'C' | 'D' | 'E', number>
}

/** A horse + its resolved PPs as the handicapper sees it in this race. */
export interface HandicapEntrant {
  horse: Horse
  entry: Entry
  /** Performances already filtered to valid-for-analysis set. */
  performances: PastPerformance[]
}

export interface HandicapInput {
  race: Race
  meet: CurrentMeetFactors
  entrants: HandicapEntrant[]
}

/** Compute the full handicapping output (§6). Pure; no RNG needed. */
export type Handicap = (input: HandicapInput) => HandicapOutput

// ──────────────────────────────────────────────────────────────────────────
// 4. SIMULATION (PRD §7)
// ──────────────────────────────────────────────────────────────────────────
/** Ability parameters derived from handicapping for one entrant (§7.2). */
export interface AbilityParams {
  programNumber: number
  horseId: string
  runningStyle: RunningStyle
  baseSpeed: number // target avg velocity (furlongs/sec)
  earlySpeed: number // multiplier on early-phase target
  lateSpeed: number // multiplier on drive-phase target
  stamina: number // resistance to energy drain
  variance: number // stochastic spread (higher for low-confidence horses)
  energyReserve0: number // starting energy, usually 1.0
  postBiasMultiplier: number
  windMultiplier: number
  surfaceStyleMultiplier: number
  connectionsMultiplier: number
}

/** Resolved entrant for the simulator: entry + horse + ability + PPs. */
export interface SimEntrant {
  entry: Entry
  horse: Horse
  ability: AbilityParams
  /** Trouble-flag history influences event likelihoods (§7.4). */
  priorTroubleFlags: PastPerformance['troubleFlags']
}

export interface SimulateInput {
  race: Race
  meet: CurrentMeetFactors
  entrants: SimEntrant[]
  /** 32-bit hex race seed. */
  seed: string
}

/**
 * Run the seeded tick simulation (§7.3–7.5). Produces the official order,
 * margins, times, full event log, and a per-tick position table sufficient
 * to drive replay WITHOUT re-simulation (§7.5, AT-15).
 *
 * Determinism contract: identical input ⇒ byte-identical RaceResult.
 */
export type Simulate = (input: SimulateInput) => RaceResult

// ──────────────────────────────────────────────────────────────────────────
// 5. PARIMUTUEL (PRD §8)
// ──────────────────────────────────────────────────────────────────────────
/** One combination's money + derived $2 payout (post-race, per pool). */
export interface PoolCombination {
  /** Program numbers defining the combination (1 for W/P/S, 2 Exacta/Quin, 3 Trifecta). */
  combination: number[]
  /** Gross dollars on this combination (crowd + user bets). */
  money: number
}

/** A frozen pool at gate-loading time. */
export interface FrozenPool {
  type: PoolType
  grossPool: number
  netPool: number
  combinations: PoolCombination[]
}

export type FrozenPools = Record<PoolType, FrozenPool>

/** A single pre-race snapshot of pools growing 20%→100% (§8.2). */
export interface PoolSnapshot {
  index: number
  /** Fraction of final size (0.2 .. 1.0). */
  fraction: number
  pools: Partial<FrozenPools>
  /** Win odds-to-1 per program number at this snapshot. */
  winOdds: Record<number, number>
  /** Exacta probable $2 payouts keyed "a,b". */
  exactaProbables: Record<string, number>
  /** Quinella probable $2 payouts keyed "a|b" (unordered, a<b). */
  quinellaProbables: Record<string, number>
}

export interface GeneratePoolsInput {
  /** Win probabilities keyed by program number. */
  pWin: Record<number, number>
  settings: PoolSettings
  /** Program numbers in the field (post-scratch). */
  fieldPrograms: number[]
  /** Distinct 32-bit hex seed for market noise (reproducibility). */
  marketSeed: string
  /** Number of pre-race snapshots (default 6). */
  snapshotCount?: number
  /** User bets to fold into the crowd money (§5.5). */
  userBets?: Bet[]
}

export interface PoolsOutput {
  /** The K pre-race movement snapshots (§8.2). */
  snapshots: PoolSnapshot[]
  /** Final frozen pools at gate. */
  frozen: FrozenPools
}

/** Generate reproducible simulated public pools + pre-race movement (§8.2). */
export type GeneratePools = (input: GeneratePoolsInput) => PoolsOutput

export interface SettleInput {
  frozen: FrozenPools
  settings: PoolSettings
  officialOrder: number[] // program numbers, strict
  userBets: Bet[]
}

export interface SettleOutput {
  payouts: import('./schemas').PayoutTable
  settlements: import('./schemas').BetSettlement[]
  /** Logged pool adjustments (winning-ticket guarantee, minus pools). */
  adjustments: string[]
}

/** Apply parimutuel math: takeout, payouts, breakage, $2.20 min, settlements (§8.3). */
export type SettlePayouts = (input: SettleInput) => SettleOutput

// ──────────────────────────────────────────────────────────────────────────
// 6. PERSISTENCE (PRD §10)
// ──────────────────────────────────────────────────────────────────────────
// Project & ExportFile types live in schemas.ts (zod-validated single source
// of truth). Re-exported here so engine consumers can import all domain
// shapes from a single module.
export type { Project, ExportFile }

/** Validation outcome for import (§10): all-or-nothing with itemized errors. */
export interface ImportResult {
  ok: boolean
  project?: Project
  issues: ValidationIssue[]
}

// ──────────────────────────────────────────────────────────────────────────
// 7. PRESENTATION STATE MACHINE (PRD §9.1)
// ──────────────────────────────────────────────────────────────────────────
/**
 * Guards + transitions for the 7-state machine. Pools freeze on entry to
 * `gate_loading`; bets accepted only in setup/pre_race (§9.1).
 * Implemented as pure reducers in state/; UI subscribes via Zustand.
 */
export interface StateTransition {
  from: import('./enums').PresentationState
  to: import('./enums').PresentationState
  /** Side effects to dispatch (freeze pools, lock entries, etc.). */
  effects: string[]
}

// Re-export zod-inferred helper type alias for consumers that want it.
export type { z }
