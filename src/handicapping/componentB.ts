/**
 * Component B — Speed Figures (PRD §6.2, weight 0.26).
 *
 * Score inputs: best-of-last-3 (0.40), recency-weighted average of last 5
 * with weights [0.35,0.25,0.18,0.13,0.09] (0.40), trend = slope of last 5
 * scaled (0.20). Output normalized to 0–100 against the field (best anchors
 * ~90). Surface/distance normalization: figures earned on a different
 * surface discounted 8%; figures at distances differing by >2f discounted 5%.
 *
 * Because field-normalization needs ALL horses, componentB returns a raw
 * composite; the blender calls normalizeComponentB across the field.
 */

import type {
  ComponentScore,
  Entry,
  PastPerformance,
  Race,
} from '@/contracts'
import { modelWeights, parTables } from '@/data'
import { chronological, resolveSpeedFigure, trend } from './shared'

export interface ComponentBInput {
  race: Race
  entry: Entry
  performances: PastPerformance[]
}

export interface ComponentBRaw {
  /** Horse index this raw score belongs to (assigned by blender). */
  horseIdx: number
  /** Pre-normalization composite (figure-scale). */
  raw: number
  /** Sub-metrics for reason snippets. */
  bestOf3: number
  recencyAvg: number
  slope: number
  /** Whether any input figure was imputed. */
  imputed: boolean
  /** Per-record normalized figures, exposed for the simulator. */
  weightedFigures: number[]
}

/** Compute Component B raw composite for one horse (PRD §6.2). */
export function componentB(input: ComponentBInput, horseIdx: number): ComponentBRaw {
  const { race } = input
  const w = modelWeights.componentB_speedFigure
  const pps = chronological(input.performances)
  const imputedAny = pps.some((p) => p.speedFigure === undefined)

  // Per-record figures, surface/distance-normalized.
  const normalized = pps.map((pp) => {
    const { figure } = resolveSpeedFigure(pp)
    let adj = figure
    if (pp.surface !== race.surface) adj *= 1 - parTables.constants.surfaceDiscount
    if (Math.abs(pp.distanceFurlongs - race.distanceFurlongs) > parTables.constants.distanceDiscountThresholdFurlongs) {
      adj *= 1 - parTables.constants.distanceDiscount
    }
    return adj
  })

  // Best of last 3 (most-recent 3).
  const last3 = normalized.slice(-3)
  const bestOf3 = last3.length > 0 ? Math.max(...last3) : 0

  // Recency-weighted average of last 5 (recencyWeights are most-recent-first).
  const last5 = normalized.slice(-5)
  let recencyAvg = 0
  let weightSum = 0
  last5.forEach((n, idx) => {
    const revIdx = last5.length - 1 - idx
    const rw = w.recencyWeights[revIdx] ?? 0
    recencyAvg += n * rw
    weightSum += rw
  })
  recencyAvg = weightSum > 0 ? recencyAvg / weightSum : 0

  // Trend = slope of last 5 raw figures.
  const last5Raw = pps.slice(-5).map((p) => resolveSpeedFigure(p).figure)
  const slope = trend(last5Raw)

  const raw =
    w.bestOfLast3 * bestOf3 +
    w.recencyWeightedAverage * recencyAvg +
    w.trend * (50 + slope * 8) // trend scaled into a 0–100 contribution inline

  return {
    horseIdx,
    raw,
    bestOf3,
    recencyAvg,
    slope,
    imputed: imputedAny,
    weightedFigures: normalized,
  }
}

/** Field-normalize raw Component B composites to 0–100 (best ≈ 90) (§6.2). */
export function normalizeComponentB(raws: number[]): number[] {
  if (raws.length === 0) return []
  const best = Math.max(...raws)
  // Anchor best → 90; each figure-point below best loses ~4 points of score.
  return raws.map((r) => clamp(90 + (r - best) * 4, 0, 100))
}

/** Build the ComponentScore (with reasons) from a raw + its normalized score. */
export function componentBScore(raw: ComponentBRaw, score: number): ComponentScore {
  return {
    component: 'B',
    score: round1(score),
    positive: bestReason(raw.bestOf3, raw.slope),
    negative: worstReason(raw.bestOf3, raw.slope),
    imputed: raw.imputed,
  }
}

// ── reason helpers ─────────────────────────────────────────────────────────
function bestReason(bestOf3: number, slope: number): string {
  if (slope > 0.5) return 'Rising speed figures'
  if (bestOf3 >= 95) return `Best last-3 figure (${Math.round(bestOf3)})`
  return `Top recent figure ${Math.round(bestOf3)}`
}
function worstReason(bestOf3: number, slope: number): string {
  if (slope < -0.5) return 'Declining speed figures'
  if (bestOf3 < 70) return `Slow recent figures (${Math.round(bestOf3)})`
  return 'Figure ceiling reached'
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
function round1(x: number): number {
  return Math.round(x * 10) / 10
}
