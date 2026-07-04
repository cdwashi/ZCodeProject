/**
 * Component D — Benter-Inspired Probabilistic Model (PRD §6.4, weight 0.24).
 *
 * A transparent conditional-logit-style multinomial — inspired by, not a
 * reproduction of, Bill Benter's approach. Per-entrant feature vector (all
 * standardized within the field) → utility u_i = Σ β_k·x_ik → probabilities
 * p_i = exp(u_i/τ) / Σ exp(u_j/τ) with temperature τ = 0.85.
 *
 * Because the probability is the OUTPUT, the "score" we report is the
 * field-normalized utility mapped to 0–100 (best ≈ 90); the canonical pWin
 * from this component is consumed by the blender (§6.6 70/30 blend).
 *
 * Interaction: paceFit × earlySpeedCount (lone-speed advantage).
 */

import type { Entry, PastPerformance, Race } from '@/contracts'
import { modelWeights } from '@/data'
import { itmRate, winRate, daysSinceLastRace, resolveSpeedFigure, connectionFactor } from './shared'
import type { CurrentMeetFactors } from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'

export interface ComponentDFieldInput {
  race: Race
  meet: CurrentMeetFactors
  /** Per-horse precomputed sub-features (see buildFeatures). */
  horses: Array<{
    entry: Entry
    performances: PastPerformance[]
    style: RunningStyle
    today: string
  }>
  /** Field-wide count of E+EP horses, for the lone-speed interaction. */
  earlySpeedCount: number
}

export interface ComponentDResult {
  /** Per-horse (index-aligned to input) raw utility. */
  utilities: number[]
  /** Per-horse Component-D win probability (softmax with τ). */
  pWin: number[]
  /** Per-horse field-normalized score 0–100 (best ≈ 90). */
  scores: number[]
}

/** Compute Component D utilities, probabilities, and scores for the field (§6.4). */
export function componentD(input: ComponentDFieldInput): ComponentDResult {
  const { race, meet, horses, earlySpeedCount } = input
  const cfg = modelWeights.componentD_benter
  const β = cfg.coefficients

  // ── Build raw feature vectors (one per horse) ──────────────────────────
  const rawFeatures = horses.map((h) => {
    const pps = h.performances
    const figs = pps.map((p) => resolveSpeedFigure(p).figure)
    const avgFig = figs.length ? figs.reduce((a, b) => a + b, 0) / figs.length : 80
    const wr = winRate(pps)
    const itm = itmRate(pps)
    const rest = daysSinceLastRace(pps, h.today)
    const distSuit = pps.filter(
      (p) => Math.abs(p.distanceFurlongs - race.distanceFurlongs) <= 1 && p.surface === race.surface,
    ).length / Math.max(1, pps.length)
    const postBias = meet.postBias.byPost[Math.min(7, Math.max(0, h.entry.postPosition - 1))] ?? 1
    const conn = (connectionFactor(meet.jockeyForm, h.entry.jockey) + connectionFactor(meet.trainerForm, h.entry.trainer)) / 2
    const fieldAvgWeight = horses.reduce((a, x) => a + x.entry.weightCarriedLbs, 0) / horses.length
    const weightDelta = h.entry.weightCarriedLbs - fieldAvgWeight
    const reliability = Math.min(1, pps.length / 5)

    return {
      normalizedSpeedRating: avgFig,
      classRating: pps.length ? pps.reduce((a, p) => a + classRankNum(p.classLevel), 0) / pps.length : 4,
      formCycleRating: 50 + (rest >= 14 && rest <= 45 ? 20 : -10),
      paceFitRating: paceFitScore(h.style),
      postBiasMultiplier: postBias,
      connectionsFactor: conn,
      weightDelta,
      daysSinceLastRace: rest,
      distanceSurfaceSuitability: distSuit * 100,
      recordReliability: reliability * 100,
      // win/itm blended into form cycle too
      _wr: wr,
      _itm: itm,
    }
  })

  // ── Standardize features within the field (z-score per column) ─────────
  const keys = [
    'normalizedSpeedRating',
    'classRating',
    'formCycleRating',
    'paceFitRating',
    'postBiasMultiplier',
    'connectionsFactor',
    'weightDelta',
    'daysSinceLastRace',
    'distanceSurfaceSuitability',
    'recordReliability',
  ] as const

  const standardized = rawFeatures.map((f) => {
    const out: Record<string, number> = {}
    for (const key of keys) {
      const col = rawFeatures.map((r) => r[key] as number)
      const mean = col.reduce((a, b) => a + b, 0) / col.length
      const variance = col.reduce((a, b) => a + (b - mean) ** 2, 0) / col.length
      const std = Math.sqrt(variance) || 1
      out[key] = ((f[key] as number) - mean) / std
    }
    return out
  })

  // ── Utility u_i = Σ β_k · x_ik + interaction ───────────────────────────
  const utilities = standardized.map((feats) => {
    let u = 0
    for (const key of keys) {
      u += (β[key] ?? 0) * feats[key]!
    }
    // Interaction: paceFit × earlySpeedCount (lone-speed advantage).
    u += cfg.interaction.coefficient * feats.paceFitRating! * (earlySpeedCount / 4)
    return u
  })

  // ── Probabilities: softmax(u/τ) ────────────────────────────────────────
  const scaled = utilities.map((u) => u / cfg.temperature)
  const maxU = Math.max(...scaled)
  const exps = scaled.map((u) => Math.exp(u - maxU))
  const sumExp = exps.reduce((a, b) => a + b, 0)
  const pWin = exps.map((e) => e / sumExp)

  // ── Scores: field-normalized utility → 0–100 (best ≈ 90) ───────────────
  const maxUtil = Math.max(...utilities)
  const scores = utilities.map((u) => clamp(90 + (u - maxUtil) * 12, 0, 100))

  return { utilities, pWin, scores }
}

/** Pace-fit sub-score (0–100) by running style (higher = better pace fit). */
function paceFitScore(style: RunningStyle): number {
  return { E: 85, EP: 75, P: 65, S: 55 }[style]
}

function classRankNum(cls: PastPerformance['classLevel']): number {
  const order = [
    'maiden_claiming', 'maiden_special', 'claiming', 'starter_allowance',
    'allowance', 'stakes_listed', 'stakes_graded_3', 'stakes_graded_2', 'stakes_graded_1',
  ]
  return order.indexOf(cls)
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
