/**
 * Component E — Current-Meet Factors (PRD §6.5, weight 0.08).
 *
 * A direct 0–100 score from the meet factor set: post bias at today's post,
 * surface style bias applied to the horse's style, hot/cold jockey and
 * trainer factors, wind alignment, and matching distance/surface trends.
 * With the Neutral meet, every horse scores 50 and this component does not
 * differentiate the field.
 */

import type {
  ComponentScore,
  CurrentMeetFactors,
  Entry,
  Race,
} from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'
import { connectionFactor } from './shared'

export interface ComponentEInput {
  race: Race
  entry: Entry
  meet: CurrentMeetFactors
  style: RunningStyle
}

/** Compute Component E score (0–100) + reason snippets (PRD §6.5). */
export function componentE(input: ComponentEInput): ComponentScore {
  const { race, entry, meet, style } = input
  const isNeutral =
    meet.postBias.byPost.every((m) => m === 1) &&
    meet.surfaceBias.frontRunner === 1 &&
    meet.surfaceBias.closer === 1

  // Post bias at today's post.
  const postBias = meet.postBias.byPost[Math.min(7, Math.max(0, entry.postPosition - 1))] ?? 1
  const postScore = clamp(50 + (postBias - 1) * 200, 0, 100)

  // Surface style bias applied to the horse's style.
  const styleBias = style === 'E' || style === 'EP' ? meet.surfaceBias.frontRunner : meet.surfaceBias.closer
  const styleScore = clamp(50 + (styleBias - 1) * 200, 0, 100)

  // Connections hot/cold.
  const jf = connectionFactor(meet.jockeyForm, entry.jockey)
  const tf = connectionFactor(meet.trainerForm, entry.trainer)
  const connScore = clamp(50 + (jf - 1) * 150 + (tf - 1) * 150, 0, 100)

  // Wind alignment.
  let windScore = 50
  if (meet.favoredWindDirection && race.windDirection === meet.favoredWindDirection) {
    windScore = 50 + meet.windEffectStrength * 40
  }

  // Matching distance/surface trend.
  const trendMatch = meet.distanceSurfaceTrends.find(
    (t) => Math.abs(t.distanceFurlongs - race.distanceFurlongs) <= 1 && t.surface === race.surface,
  )
  const trendScore = trendMatch ? clamp(50 + (trendMatch.styleBias - 1) * 200, 0, 100) : 50

  const score = (postScore + styleScore + connScore + windScore + trendScore) / 5

  return {
    component: 'E',
    score: round1(clamp(score, 0, 100)),
    positive: isNeutral ? 'Neutral meet (no edge)' : positiveReason(postBias, styleBias, jf, tf),
    negative: isNeutral ? 'Neutral meet (no edge)' : negativeReason(postBias, styleBias, jf, tf),
    imputed: false,
  }
}

function positiveReason(postBias: number, styleBias: number, jf: number, tf: number): string {
  if (postBias >= 1.03) return 'Meet favors this post'
  if (styleBias >= 1.03) return 'Meet favors this running style'
  if (jf > 1.05 || tf > 1.05) return 'Hot connections at the meet'
  return 'Meet factors neutral'
}
function negativeReason(postBias: number, styleBias: number, jf: number, tf: number): string {
  if (postBias <= 0.97) return 'Negative post bias at this meet'
  if (styleBias <= 0.97) return 'Style disadvantaged by surface bias'
  if (jf < 0.95 || tf < 0.95) return 'Cold connections at the meet'
  return 'No meet edge'
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
function round1(x: number): number {
  return Math.round(x * 10) / 10
}
