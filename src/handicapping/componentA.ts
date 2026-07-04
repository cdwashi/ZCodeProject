/**
 * Component A — Ainslie-Style Factor Analysis (PRD §6.1, weight 0.22).
 *
 * A checklist-style 0–100 rating built from Tom Ainslie's classic factor
 * hierarchy, computed from past performances. Sub-weights come from
 * model_weights_v1.componentA_ainslie:
 *   class 0.30 · formCycle 0.25 · consistency 0.15 · connections 0.15 · postWeight 0.15
 */

import type {
  ComponentScore,
  CurrentMeetFactors,
  Entry,
  PastPerformance,
  Race,
} from '@/contracts'
import type { ClassLevel } from '@/contracts/enums'
import { modelWeights } from '@/data'
import {
  chronological,
  classRank,
  connectionFactor,
  daysSinceLastRace,
  itmRate,
  winRate,
} from './shared'

export interface ComponentAInput {
  race: Race
  entry: Entry
  performances: PastPerformance[]
  meet: CurrentMeetFactors
  /** Average weight carried across the field, for the weight-delta penalty. */
  fieldAvgWeight: number
  today: string
}

/** Compute Component A score (0–100) + reason snippets (PRD §6.1). */
export function componentA(input: ComponentAInput): ComponentScore {
  const { race, entry, performances, meet, fieldAvgWeight, today } = input
  const w = modelWeights.componentA_ainslie
  const pps = chronological(performances)
  const imputed = pps.length === 0

  // ── Class (30%) ────────────────────────────────────────────────────────
  // Credit for competitive finishes (≤3 lengths beaten) at today's class or
  // higher; penalty for climbing 2+ levels into today's race.
  const todayRank = classRank(race.classLevel)
  let competitiveAtClass = 0
  let climbedTooMuch = false
  for (const pp of pps) {
    if (classRank(pp.classLevel) >= todayRank && pp.marginLengths <= 3) {
      competitiveAtClass++
    }
  }
  // Compare today's class to the horse's recent class level (avg of last 3).
  const recentClasses = pps.slice(-3).map((p) => classRank(p.classLevel))
  const recentAvgClass =
    recentClasses.length > 0
      ? recentClasses.reduce((a, b) => a + b, 0) / recentClasses.length
      : todayRank
  if (todayRank - recentAvgClass >= 2) climbedTooMuch = true
  const classScore = clamp(
    45 + competitiveAtClass * 12 - (climbedTooMuch ? 25 : 0) + (recentAvgClass - todayRank) * 6,
    0,
    100,
  )

  // ── Form cycle (25%) ───────────────────────────────────────────────────
  // Ideal layoff 14–45 days; penalty for >90 without a workout; finish trend
  // over last 3; improving/declining beaten-lengths trend.
  const rest = daysSinceLastRace(pps, today)
  let restScore: number
  if (rest >= 14 && rest <= 45) restScore = 90
  else if (rest < 14) restScore = 70 - (14 - rest) * 2
  else restScore = Math.max(20, 90 - (rest - 45) * 0.8)
  const last3Finishes = pps.slice(-3).map((p) => p.finishPosition)
  const finishImproving =
    last3Finishes.length === 3 &&
    last3Finishes[2]! <= last3Finishes[0]! // lower position number = better
  const formScore = clamp(
    restScore + (finishImproving ? 10 : -5),
    0,
    100,
  )

  // ── Consistency & condition (15%) ──────────────────────────────────────
  const wr = winRate(pps)
  const itm = itmRate(pps)
  // Bonus for wins at today's distance/surface.
  const winsAtTodaySurfaceDist = pps.filter(
    (p) =>
      p.finishPosition === 1 &&
      p.surface === race.surface &&
      Math.abs(p.distanceFurlongs - race.distanceFurlongs) <= 1,
  ).length
  const consistencyScore = clamp(
    35 + wr * 80 + itm * 25 + winsAtTodaySurfaceDist * 8,
    0,
    100,
  )

  // ── Connections (15%) ──────────────────────────────────────────────────
  const jockeyF = connectionFactor(meet.jockeyForm, entry.jockey)
  const trainerF = connectionFactor(meet.trainerForm, entry.trainer)
  const connectionsScore = clamp(
    40 + (jockeyF - 1) * 150 + (trainerF - 1) * 150,
    0,
    100,
  )

  // ── Post & weight (15%) ────────────────────────────────────────────────
  // Post-position bias from meet factors at today's post (index by post-1).
  const postBias = meet.postBias.byPost[Math.min(7, Math.max(0, entry.postPosition - 1))] ?? 1
  // Weight-carried delta vs field average: −1 point per 2 lbs above average
  // beyond 3 lbs (PRD §6.1).
  const weightDelta = entry.weightCarriedLbs - fieldAvgWeight
  const weightPenalty = weightDelta > 3 ? -Math.floor((weightDelta - 3) / 2) : 0
  const postScore = clamp(
    50 + (postBias - 1) * 200 + weightPenalty + (weightDelta < -3 ? 8 : 0),
    0,
    100,
  )

  const score =
    w.class * classScore +
    w.formCycle * formScore +
    w.consistency * consistencyScore +
    w.connections * connectionsScore +
    w.postWeight * postScore

  // ── Reason snippets (top positive / negative) ──────────────────────────
  const subscores: Array<[string, number, string]> = [
    ['class', classScore, classReason(classScore, competitiveAtClass, climbedTooMuch)],
    ['form', formScore, formReason(rest, finishImproving)],
    ['consistency', consistencyScore, consistencyReason(wr, itm, winsAtTodaySurfaceDist)],
    ['connections', connectionsScore, connectionsReason(jockeyF, trainerF)],
    ['post/weight', postScore, postReason(postBias, weightDelta)],
  ]
  subscores.sort((a, b) => b[1] - a[1])
  const positive = subscores[0]![2]
  const negative = subscores[subscores.length - 1]![2]

  return {
    component: 'A',
    score: round1(score),
    positive,
    negative,
    imputed,
  }
}

// ── reason-string helpers ──────────────────────────────────────────────────
function classReason(score: number, competitive: number, climbed: boolean): string {
  if (climbed) return 'Stepping up 2+ class levels'
  if (score >= 65) return `${competitive} competitive finishes at this class or higher`
  return 'Class fit unproven'
}
function formReason(rest: number, improving: boolean): string {
  if (rest > 90) return `Long layoff (${rest} days)`
  if (improving) return `Improving form, rested ${rest} days`
  if (rest >= 14 && rest <= 45) return `Well-spaced (${rest} days since last run)`
  return 'Form questions'
}
function consistencyReason(wr: number, itm: number, winsToday: number): string {
  if (winsToday > 0) return `${winsToday} wins at today's trip`
  if (wr >= 0.25) return `${pct(wr)} win rate`
  if (itm >= 0.5) return `${pct(itm)} in-the-money rate`
  return `Low ITM rate (${pct(itm)})`
}
function connectionsReason(jf: number, tf: number): string {
  if (jf > 1.05 || tf > 1.05) return 'Hot jockey/trainer combo'
  if (jf < 0.95 || tf < 0.95) return 'Cold connections'
  return 'Neutral connections'
}
function postReason(bias: number, weightDelta: number): string {
  if (bias >= 1.03) return 'Favorable post position'
  if (bias <= 0.97) return 'Negative post bias'
  if (weightDelta > 3) return `Carrying high weight (+${Math.round(weightDelta)} lbs)`
  return 'Even post/weight'
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
function round1(x: number): number {
  return Math.round(x * 10) / 10
}
function pct(x: number): string {
  return `${Math.round(x * 100)}%`
}

/** Re-export for the type-only consumer (the entry's class). */
export type { ClassLevel }
