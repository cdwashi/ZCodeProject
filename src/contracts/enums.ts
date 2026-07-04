/**
 * TRS enumerations — PRD §5.1.
 *
 * Conventions:
 *  - All enums are string unions (no TS `enum`, which is forbidden by
 *    `erasableSyntaxOnly`). Each ships with a zod schema AND a readonly tuple
 *    of allowed values for runtime iteration / dropdowns / validation reports.
 *  - `class_level` is ordinal low→high; CLASS_LEVEL_ORDER gives the rank used
 *    by class-movement logic in ingestion (§5.6) and Component A (§6.1).
 */

import { z } from 'zod'

// ── surface ────────────────────────────────────────────────────────────────
export const SURFACE = ['dirt', 'turf', 'synthetic'] as const
export type Surface = (typeof SURFACE)[number]
export const surfaceSchema = z.enum(SURFACE)

// ── track condition (chosen by surface) ────────────────────────────────────
export const CONDITION_DIRT = ['fast', 'good', 'muddy', 'sloppy'] as const
export type ConditionDirt = (typeof CONDITION_DIRT)[number]
export const conditionDirtSchema = z.enum(CONDITION_DIRT)

export const CONDITION_TURF = ['firm', 'good', 'yielding', 'soft'] as const
export type ConditionTurf = (typeof CONDITION_TURF)[number]
export const conditionTurfSchema = z.enum(CONDITION_TURF)

/** Union of all valid track conditions regardless of surface. */
export const CONDITION_ALL = [...CONDITION_DIRT, ...CONDITION_TURF] as const
export type Condition = (typeof CONDITION_ALL)[number]
export const conditionSchema = z.enum(CONDITION_ALL)

// ── sex ────────────────────────────────────────────────────────────────────
export const SEX = ['colt', 'filly', 'gelding', 'horse', 'mare', 'ridgling'] as const
export type Sex = (typeof SEX)[number]
export const sexSchema = z.enum(SEX)

// ── running style ──────────────────────────────────────────────────────────
export const RUNNING_STYLE = ['E', 'EP', 'P', 'S'] as const
export type RunningStyle = (typeof RUNNING_STYLE)[number]
export const runningStyleSchema = z.enum(RUNNING_STYLE)

/** Human label for each running style (UI / reason codes). */
export const RUNNING_STYLE_LABEL: Record<RunningStyle, string> = {
  E: 'front-runner',
  EP: 'presser',
  P: 'stalker',
  S: 'closer',
}

// ── wind direction (8-point) ───────────────────────────────────────────────
export const WIND_DIRECTION = [
  'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW',
] as const
export type WindDirection = (typeof WIND_DIRECTION)[number]
export const windDirectionSchema = z.enum(WIND_DIRECTION)

// ── class level (ordinal, low → high) ─────────────────────────────────────
export const CLASS_LEVEL = [
  'maiden_claiming',
  'maiden_special',
  'claiming',
  'starter_allowance',
  'allowance',
  'stakes_listed',
  'stakes_graded_3',
  'stakes_graded_2',
  'stakes_graded_1',
] as const
export type ClassLevel = (typeof CLASS_LEVEL)[number]
export const classLevelSchema = z.enum(CLASS_LEVEL)

/** Rank 0..8; used for class-movement and Component A class checks. */
export const CLASS_LEVEL_ORDER: Readonly<Record<ClassLevel, number>> = Object.fromEntries(
  CLASS_LEVEL.map((c, i) => [c, i]),
) as Record<ClassLevel, number>

// ── provenance ─────────────────────────────────────────────────────────────
export const PROVENANCE = ['manual', 'csv', 'ai_generated'] as const
export type Provenance = (typeof PROVENANCE)[number]
export const provenanceSchema = z.enum(PROVENANCE)

// ── race status (§5.7) ────────────────────────────────────────────────────
export const RACE_STATUS = ['draft', 'ready', 'running', 'official'] as const
export type RaceStatus = (typeof RACE_STATUS)[number]
export const raceStatusSchema = z.enum(RACE_STATUS)

// ── presentation state machine (§9.1) ─────────────────────────────────────
export const PRESENTATION_STATE = [
  'setup',
  'pre_race',
  'gate_loading',
  'live_race',
  'official_result',
  'post_race_payouts',
  'replay_available',
] as const
export type PresentationState = (typeof PRESENTATION_STATE)[number]
export const presentationStateSchema = z.enum(PRESENTATION_STATE)

// ── weather (§5.3 / FR-3.1) ───────────────────────────────────────────────
export const WEATHER = ['clear', 'overcast', 'rain'] as const
export type Weather = (typeof WEATHER)[number]
export const weatherSchema = z.enum(WEATHER)

// ── wager types (§8.1) ────────────────────────────────────────────────────
export const BET_TYPE = [
  'win',
  'place',
  'show',
  'exacta',
  'exacta_box',
  'quinella',
  'trifecta',
  'trifecta_box',
  'trifecta_key',
] as const
export type BetType = (typeof BET_TYPE)[number]
export const betTypeSchema = z.enum(BET_TYPE)

/** Display label; note Exacta is shown as "Exacta (Perfecta)" per FR-5.3 / AT-10. */
export const BET_TYPE_LABEL: Record<BetType, string> = {
  win: 'Win',
  place: 'Place',
  show: 'Show',
  exacta: 'Exacta (Perfecta)',
  exacta_box: 'Exacta (Perfecta) Box',
  quinella: 'Quinella',
  trifecta: 'Trifecta',
  trifecta_box: 'Trifecta Box',
  trifecta_key: 'Trifecta Key',
}

// ── pool types (§8.2) ──────────────────────────────────────────────────────
export const POOL_TYPE = [
  'win',
  'place',
  'show',
  'exacta',
  'quinella',
  'trifecta',
] as const
export type PoolType = (typeof POOL_TYPE)[number]
export const poolTypeSchema = z.enum(POOL_TYPE)

// ── trouble flags (§5.3) ───────────────────────────────────────────────────
export const TROUBLE_FLAG = [
  'bumped_start',
  'slow_break',
  'wide_trip',
  'blocked',
  'checked',
  'steadied',
  'lugged',
  'pace_duel',
  'clipped_heels',
] as const
export type TroubleFlag = (typeof TROUBLE_FLAG)[number]
export const troubleFlagSchema = z.enum(TROUBLE_FLAG)

// ── simulation event types (§7.4) ──────────────────────────────────────────
export const SIM_EVENT_TYPE = [
  'slow_break',
  'bumped_start',
  'pace_duel',
  'traffic',
  'blocked',
  'checked',
  'wide_trip',
  'jockey_move',
  'late_kick',
  'fade',
  'surface_effect',
  'phase', // non-trouble phase markers: "They're off!", fraction callouts, "Wire!"
] as const
export type SimEventType = (typeof SIM_EVENT_TYPE)[number]
export const simEventTypeSchema = z.enum(SIM_EVENT_TYPE)

// ── AI generation archetypes (§5.6) ────────────────────────────────────────
export const AI_ARCHETYPE = [
  'star',
  'solid',
  'average',
  'longshot',
  'random',
] as const
export type AiArchetype = (typeof AI_ARCHETYPE)[number]
export const aiArchetypeSchema = z.enum(AI_ARCHETYPE)

// ── ability archetype mapping for AI gen: target pWin band within a field ─
export const AI_ARCHETYPE_TARGET: Record<AiArchetype, { pWinMin: number; pWinMax: number }> = {
  star: { pWinMin: 0.28, pWinMax: 0.45 },
  solid: { pWinMin: 0.16, pWinMax: 0.27 },
  average: { pWinMin: 0.08, pWinMax: 0.15 },
  longshot: { pWinMin: 0.02, pWinMax: 0.07 },
  random: { pWinMin: 0.02, pWinMax: 0.45 },
}
