/**
 * Component C — Pace Analysis (PRD §6.3, weight 0.20).
 *
 * 1. Project the pace scenario from the count of E + EP horses in the field:
 *      soft (0–1) · honest (2) · contested (3) · meltdown (4+)
 * 2. Score each horse via the style × scenario matchup matrix.
 * 3. Adjust ±10 by comparing the horse's early-pace figures (first-half
 *    fractions vs par) and late energy (closing fraction vs par).
 * 4. Wind: if race wind == meet.favoredWindDirection, E/EP gain
 *    +8·windEffectStrength·(windSpeed/15); closers lose the same. Reversed
 *    for opposing wind.
 */

import type {
  ComponentScore,
  CurrentMeetFactors,
  Entry,
  PastPerformance,
  Race,
} from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'
import { modelWeights } from '@/data'
import { classifyStyle, chronological } from './shared'

export interface ComponentCFieldContext {
  /** Count of E + EP horses in the field → sets the scenario. */
  earlySpeedCount: number
  scenario: 'soft' | 'honest' | 'contested' | 'meltdown'
}

/** Derive the field-wide pace scenario from running styles (PRD §6.3). */
export function paceScenario(styles: RunningStyle[]): ComponentCFieldContext['scenario'] {
  const earlySpeedCount = styles.filter((s) => s === 'E' || s === 'EP').length
  if (earlySpeedCount <= 1) return 'soft'
  if (earlySpeedCount === 2) return 'honest'
  if (earlySpeedCount === 3) return 'contested'
  return 'meltdown'
}

export interface ComponentCInput {
  race: Race
  entry: Entry
  performances: PastPerformance[]
  meet: CurrentMeetFactors
  style: RunningStyle
  scenario: ComponentCFieldContext['scenario']
}

/** Compute Component C score (0–100) + reason snippets (PRD §6.3). */
export function componentC(input: ComponentCInput): ComponentScore {
  const { race, performances, meet, style, scenario } = input
  const m = modelWeights.componentC_pace
  const pps = chronological(performances)
  const imputed = pps.length === 0

  // Base matchup-matrix score.
  let score = m.matchupMatrix[style][scenario]

  // ±10 early/late energy adjustment vs par (use fractional times if present).
  const earlyAdj = earlyPaceAdj(pps, race)
  const lateAdj = lateEnergyAdj(pps, race)
  score += clamp(earlyAdj + lateAdj, -m.earlyLateAdjustMax, m.earlyLateAdjustMax)

  // Wind adjustment (PRD §6.3 wind rule).
  const wind = windAdjust(race, meet, style)
  score += wind

  score = clamp(score, 0, 100)

  return {
    component: 'C',
    score: round1(score),
    positive: positiveReason(style, scenario, earlyAdj, wind),
    negative: negativeReason(style, scenario, lateAdj),
    imputed,
  }
}

/** Early-pace adjustment: positive if the horse's first-half fractions are fast vs a ~45s par. */
function earlyPaceAdj(pps: PastPerformance[], _race: Race): number {
  const withHalf = pps.filter((p) => p.fractionalTimes.halfSec !== undefined)
  if (withHalf.length === 0) return 0
  const avgHalf = withHalf.reduce((a, p) => a + (p.fractionalTimes.halfSec ?? 46), 0) / withHalf.length
  // Faster than 45.5s half = positive early pace.
  return clamp((45.5 - avgHalf) * 1.5, -6, 6)
}

/** Late-energy adjustment: positive if the horse closes well (low closing fraction time). */
function lateEnergyAdj(pps: PastPerformance[], race: Race): number {
  const closers = pps.filter((p) => p.closingFractionSec !== undefined)
  if (closers.length === 0) return 0
  const avgClose = closers.reduce((a, p) => a + (p.closingFractionSec ?? 13), 0) / closers.length
  // A closing fraction under 12.5s is strong late energy.
  const baseline = race.distanceFurlongs >= 8 ? 12.8 : 12.5
  return clamp((baseline - avgClose) * 1.5, -4, 4)
}

/** Wind adjustment per §6.3. */
function windAdjust(
  race: Race,
  meet: CurrentMeetFactors,
  style: RunningStyle,
): number {
  if (!meet.favoredWindDirection || race.windSpeedMph <= 0) return 0
  const strength = meet.windEffectStrength * (race.windSpeedMph / 15)
  const coeff = modelWeights.componentC_pace.windStyleGain.coefficient // 8
  const isEarlySpeed = style === 'E' || style === 'EP'
  const favored = race.windDirection === meet.favoredWindDirection
  // Favored wind helps early-speed styles, hurts closers; reversed otherwise.
  const sign = favored ? (isEarlySpeed ? 1 : -1) : isEarlySpeed ? -0.5 : 0.5
  return sign * coeff * strength
}

function positiveReason(
  style: RunningStyle,
  scenario: string,
  earlyAdj: number,
  wind: number,
): string {
  if (wind > 2) return 'Wind favors running style'
  if (earlyAdj > 2) return 'Strong early pace figures'
  return `${styleLabel(style)} fits a ${scenario} pace`
}
function negativeReason(
  style: RunningStyle,
  scenario: string,
  lateAdj: number,
): string {
  if (lateAdj < -2) return 'Weak late energy'
  if ((style === 'E' || style === 'EP') && scenario === 'meltdown') return 'Speed meltdown scenario'
  if ((style === 'S' || style === 'P') && scenario === 'soft') return 'No pace to close into'
  return 'Pace fit neutral'
}
function styleLabel(s: RunningStyle): string {
  return { E: 'Front-running', EP: 'Pressing', P: 'Stalking', S: 'Closing' }[s]
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
function round1(x: number): number {
  return Math.round(x * 10) / 10
}

export { classifyStyle }
