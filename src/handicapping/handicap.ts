/**
 * TRS handicapping blender + entry point (PRD §6.6).
 *
 * Combines Components A–E into per-horse composite ratings, converts them to
 * calibrated win probabilities (softmax over R/12, then 70/30 blend with the
 * Component-D multinomial), derives place/show/finish distribution via the
 * Harville method, and emits fair odds, confidence, and reason codes.
 *
 * Pure: no RNG, no I/O. Determinism holds trivially (same inputs ⇒ same output).
 */

import type {
  ComponentScore,
  ConfidenceDeduction,
  HandicapForHorse,
  HandicapOutput,
  PastPerformance,
  CurrentMeetFactors,
} from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'
import { modelWeights } from '@/data'
import {
  softmaxScaled,
  harvilleTop3,
  decimalToFractionOdds,
  clamp,
} from '@/core/math'
import { classifyStyle, chronological, daysSinceLastRace } from './shared'
import { componentA } from './componentA'
import { componentB, normalizeComponentB, componentBScore } from './componentB'
import { componentC, paceScenario } from './componentC'
import { componentD } from './componentD'
import { componentE } from './componentE'
import type { Handicap } from '@/contracts'

const COMPONENT_KEYS = ['A', 'B', 'C', 'D', 'E'] as const

/** Compute the full handicapping output for a race (PRD §6). */
export const handicap: Handicap = (input): HandicapOutput => {
  const { race, meet, entrants } = input
  const today = race.date
  const blend = modelWeights.blendWeights
  const fieldAvgWeight =
    entrants.reduce((a, e) => a + e.entry.weightCarriedLbs, 0) / entrants.length

  // ── Resolve each horse's running style ─────────────────────────────────
  const styles: RunningStyle[] = entrants.map((e) =>
    classifyStyle(e.performances, e.horse.runningStyle),
  )
  const scenario = paceScenario(styles)
  const earlySpeedCount = styles.filter((s) => s === 'E' || s === 'EP').length

  // ── Component B: raw composites first (need field-normalization) ───────
  const bRaws = entrants.map((e, i) =>
    componentB({ race, entry: e.entry, performances: e.performances }, i),
  )
  const bNormalized = normalizeComponentB(bRaws.map((r) => r.raw))

  // ── Component D: whole-field computation ───────────────────────────────
  const dResult = componentD({
    race,
    meet,
    horses: entrants.map((e, i) => ({
      entry: e.entry,
      performances: e.performances,
      style: styles[i]!,
      today,
    })),
    earlySpeedCount,
  })

  // ── Per-horse component scores ─────────────────────────────────────────
  const perHorse: HandicapForHorse[] = entrants.map((entrant, i) => {
    const components: ComponentScore[] = []

    // A — Ainslie
    const aScore = componentA({
      race,
      entry: entrant.entry,
      performances: entrant.performances,
      meet,
      fieldAvgWeight,
      today,
    })
    components.push(aScore)

    // B — Speed figures (already computed; assemble score)
    const bScore = componentBScore(bRaws[i]!, bNormalized[i]!)
    components.push(bScore)

    // C — Pace
    const cScore = componentC({
      race,
      entry: entrant.entry,
      performances: entrant.performances,
      meet,
      style: styles[i]!,
      scenario,
    })
    components.push(cScore)

    // D — Benter (use the field-computed score/prob)
    components.push({
      component: 'D',
      score: round1(dResult.scores[i]!),
      positive: dReasonPositive(dResult.utilities[i]!),
      negative: dReasonNegative(dResult.utilities[i]!),
      imputed: entrant.performances.length === 0,
    })

    // E — Meet factors
    const eScore = componentE({
      race,
      entry: entrant.entry,
      meet,
      style: styles[i]!,
    })
    components.push(eScore)

    // ── Composite rating R_i (§6.6) ──────────────────────────────────────
    const byKey = Object.fromEntries(components.map((c) => [c.component, c.score])) as Record<
      'A' | 'B' | 'C' | 'D' | 'E',
      number
    >
    const compositeRating =
      blend.A * byKey.A +
      blend.B * byKey.B +
      blend.C * byKey.C +
      blend.D * byKey.D +
      blend.E * byKey.E

    return {
      programNumber: entrant.entry.programNumber,
      horseId: entrant.horse.id,
      components,
      compositeRating: round1(compositeRating),
      // placeholders filled after field-level probability pass
      pWin: 0,
      pPlace: 0,
      pShow: 0,
      pFirst: 0,
      pSecond: 0,
      pThird: 0,
      fairOddsDecimal: 0,
      fairOddsFraction: '',
      projectedFinish: 0,
      confidence: 0,
      confidenceDeductions: [],
      reasonCodes: [],
      warnings: [],
    }
  })

  // ── Win probability: softmax(R/12) blended 70/30 with Component D (§6.6) ─
  const pb = modelWeights.probabilityBlend
  const compositeProbs = softmaxScaled(
    perHorse.map((h) => h.compositeRating),
    pb.softmaxScaleConstant,
  )
  const pWin = perHorse.map((_, i) =>
    clamp(pb.blendComposite * compositeProbs[i]! + pb.blendBenter * dResult.pWin[i]!, 0, 1),
  )
  // Renormalize so the field sums to exactly 1.
  const pWinSum = pWin.reduce((a, b) => a + b, 0)
  const pWinNorm = pWin.map((p) => p / pWinSum)

  // ── Harville place/show/finish distribution (§6.6) ─────────────────────
  const { pFirst, pSecond, pThird } = harvilleTop3(pWinNorm)
  const pPlace = perHorse.map((_, i) => pFirst[i]! + pSecond[i]!)
  const pShow = perHorse.map((_, i) => pFirst[i]! + pSecond[i]! + pThird[i]!)

  // ── Projected finish order (rank by pWin desc) ─────────────────────────
  const order = perHorse
    .map((_, i) => i)
    .sort((a, b) => pWinNorm[b]! - pWinNorm[a]!)
  const projectedFinishByHorse = new Map<number, number>()
  order.forEach((horseIdx, pos) => projectedFinishByHorse.set(horseIdx, pos + 1))

  // ── Fill per-horse final fields ────────────────────────────────────────
  for (let i = 0; i < perHorse.length; i++) {
    const h = perHorse[i]!
    h.pWin = pWinNorm[i]!
    h.pPlace = pPlace[i]!
    h.pShow = pShow[i]!
    h.pFirst = pFirst[i]!
    h.pSecond = pSecond[i]!
    h.pThird = pThird[i]!
    h.fairOddsDecimal = round2(1 / h.pWin - 1)
    h.fairOddsFraction = decimalToFractionOdds(h.fairOddsDecimal)
    h.projectedFinish = projectedFinishByHorse.get(i)!
    const { confidence, deductions, warnings } = computeConfidence(
      entrants[i]!.performances,
      meet,
      entrants[i]!.entry,
      today,
    )
    h.confidence = confidence
    h.confidenceDeductions = deductions
    h.warnings = warnings
    h.reasonCodes = buildReasonCodes(h)
  }

  const fieldConfidence =
    perHorse.reduce((a, h) => a + h.confidence, 0) / perHorse.length

  return {
    raceId: race.id,
    perHorse,
    fieldConfidence: round1(fieldConfidence),
    weights: { ...blend },
  }
}

/** Compute per-entrant confidence + deductions (PRD §6.6, AT-4). */
function computeConfidence(
  pps: PastPerformance[],
  meet: CurrentMeetFactors,
  entry: { jockey: string; trainer: string },
  today: string,
): { confidence: number; deductions: ConfidenceDeduction[]; warnings: string[] } {
  const c = modelWeights.confidence
  const deductions: ConfidenceDeduction[] = []
  const warnings: string[] = []
  let confidence = 100

  const missing = Math.max(0, 5 - pps.length)
  if (missing > 0) {
    deductions.push({ reason: `Only ${pps.length} past performances (< 5)`, points: missing * c.missingPerformancePerBelow5 })
    warnings.push(`Insufficient data: ${pps.length} of 5 past performances`)
    confidence -= missing * c.missingPerformancePerBelow5
  }

  const missingFractFig = pps.filter(
    (p) => p.fractionalTimes.halfSec === undefined || p.speedFigure === undefined,
  ).length
  if (missingFractFig > 0) {
    deductions.push({ reason: `${missingFractFig} records missing fractionals/speed figure`, points: missingFractFig * c.missingFractionalsOrSpeedFigure })
    confidence -= missingFractFig * c.missingFractionalsOrSpeedFigure
  }

  if (pps.length > 0 && pps.every((p) => p.provenance === 'ai_generated')) {
    deductions.push({ reason: 'All records AI-generated', points: c.allAiGenerated })
    confidence -= c.allAiGenerated
  }

  const rest = daysSinceLastRace(pps, today)
  if (pps.length > 0 && rest > 90) {
    deductions.push({ reason: `Most recent race ${rest} days ago`, points: c.mostRecentOver90Days })
    warnings.push(`Long layoff: ${rest} days since last race`)
    confidence -= c.mostRecentOver90Days
  }

  const isNeutral =
    meet.postBias.byPost.every((m) => m === 1) && meet.surfaceBias.frontRunner === 1
  if (!isNeutral) {
    let unmatched = 0
    if (!meet.jockeyForm.some((f) => f.name.toLowerCase() === entry.jockey.toLowerCase())) unmatched++
    if (!meet.trainerForm.some((f) => f.name.toLowerCase() === entry.trainer.toLowerCase())) unmatched++
    if (unmatched > 0) {
      deductions.push({ reason: `${unmatched} unmatched connection(s) at non-neutral meet`, points: unmatched * c.unmatchedJockeyOrTrainerNonNeutral })
      confidence -= unmatched * c.unmatchedJockeyOrTrainerNonNeutral
    }
  }

  return { confidence: Math.max(0, Math.round(confidence)), deductions, warnings }
}

/** Build 2–5 human-readable reason codes per horse from component snippets (§6.6). */
function buildReasonCodes(h: HandicapForHorse): string[] {
  // Collect positive + negative snippets, de-duped, capped at 5, min 2.
  const codes = new Set<string>()
  for (const c of h.components) {
    if (c.positive) codes.add(c.positive)
  }
  for (const c of h.components) {
    if (c.negative && codes.size < 5) codes.add(c.negative)
  }
  const list = [...codes].slice(0, 5)
  while (list.length < 2) list.push('Average field fit')
  return list
}

function dReasonPositive(u: number): string {
  return u >= 0 ? 'Model features favor this horse' : 'Within model range'
}
function dReasonNegative(u: number): string {
  return u < 0 ? 'Model features discount this horse' : 'No model red flags'
}

function round1(x: number): number {
  return Math.round(x * 10) / 10
}
function round2(x: number): number {
  return Math.round(x * 100) / 100
}

export { chronological, COMPONENT_KEYS }
