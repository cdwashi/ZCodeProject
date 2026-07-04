/**
 * TRS versioned data files — single typed access point (PRD §NFR-6).
 *
 * model_weights_v1.json and par_tables_v1.json hold the fixed expert-default
 * coefficients and par tables. neutral_meet.json is the built-in default meet.
 * These live OUTSIDE code so weights/tables can be revised without touching
 * engine logic (and so the "How the model works" page renders from data).
 *
 * Types here are asserted from the JSON shape; the data-load test confirms
 * the on-disk files match what the engines expect.
 */

import type { ClassLevel, Surface } from '@/contracts/enums'
import type { CurrentMeetFactors } from '@/contracts/schemas'
import modelWeightsRaw from './model_weights_v1.json'
import parTablesRaw from './par_tables_v1.json'
import neutralMeetRaw from './neutral_meet.json'

/**
 * Strip `$comment` keys recursively. The shipped JSON files are
 * self-documenting (every object carries a `$comment`), but engine code that
 * iterates `Object.keys/values/entries` must not trip over documentation.
 * Comments are for humans reading the file, not for the runtime.
 */
function stripComments<T>(node: T): T {
  if (Array.isArray(node)) return node.map(stripComments) as unknown as T
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === '$comment') continue
      out[k] = stripComments(v)
    }
    return out as T
  }
  return node
}

// ── model_weights_v1.json ──────────────────────────────────────────────────
export const modelWeights = stripComments(modelWeightsRaw) as typeof modelWeightsRaw & {
  blendWeights: { A: number; B: number; C: number; D: number; E: number }
  componentB_speedFigure: {
    bestOfLast3: number
    recencyWeightedAverage: number
    trend: number
    recencyWeights: number[]
  }
  componentA_ainslie: {
    class: number
    formCycle: number
    consistency: number
    connections: number
    postWeight: number
  }
  componentC_pace: {
    scenarioThresholds: Record<string, number | number[]>
    matchupMatrix: Record<string, Record<string, number>>
    earlyLateAdjustMax: number
    windStyleGain: { coefficient: number }
  }
  componentD_benter: {
    temperature: number
    coefficients: Record<string, number>
    interaction: { name: string; coefficient: number }
  }
  probabilityBlend: {
    softmaxScaleConstant: number
    blendComposite: number
    blendBenter: number
  }
  confidence: {
    missingPerformancePerBelow5: number
    missingFractionalsOrSpeedFigure: number
    allAiGenerated: number
    mostRecentOver90Days: number
    unmatchedJockeyOrTrainerNonNeutral: number
  }
  marketModel: {
    longshotBiasGamma: number
    poolShares: Record<string, number>
  }
}

// ── par_tables_v1.json ─────────────────────────────────────────────────────
export interface ParTables {
  distances: number[]
  parTime: Record<string, Record<string, number>>
  basePar: Record<string, Record<string, number>>
  timeBounds: Record<string, [number, number]>
  pacePar: { earlyPaceFig: number; latePaceFig: number }
  constants: {
    lengthsPerSecond: number
    speedFigureSecondsPerPoint: number
    surfaceDiscount: number
    distanceDiscount: number
    distanceDiscountThresholdFurlongs: number
  }
}
export const parTables = stripComments(parTablesRaw) as unknown as ParTables

/** Look up par time (sec) for a distance/class; returns undefined if missing. */
export function parTimeFor(
  distanceFurlongs: number,
  classLevel: ClassLevel,
): number | undefined {
  const key = String(distanceFurlongs)
  return parTables.parTime[key]?.[classLevel]
}

/** Look up base par figure for §6.2 speed-figure computation. */
export function baseParFor(
  distanceFurlongs: number,
  classLevel: ClassLevel,
): number | undefined {
  const key = String(distanceFurlongs)
  return parTables.basePar[key]?.[classLevel]
}

/** Min/max plausible final-time window for §5.5 validation. */
export function timeBoundsFor(distanceFurlongs: number): [number, number] | undefined {
  return parTables.timeBounds[String(distanceFurlongs)]
}

/** Snap a race distance (which may be any 0.5-step 4.5–12) to a known table key. */
export function nearestDistance(distanceFurlongs: number): number {
  let best = parTables.distances[0]
  let bestDelta = Math.abs(distanceFurlongs - best)
  for (const d of parTables.distances) {
    const delta = Math.abs(distanceFurlongs - d)
    if (delta < bestDelta) {
      best = d
      bestDelta = delta
    }
  }
  return best
}

// ── neutral meet ───────────────────────────────────────────────────────────
export const NEUTRAL_MEET_ID = '00000000-0000-4000-8000-000000000000'
export const neutralMeet = stripComments(neutralMeetRaw) as unknown as CurrentMeetFactors

export type { ClassLevel, Surface }
