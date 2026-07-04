/**
 * TRS ability mapping (PRD §7.2).
 *
 * Converts handicapping output + entrant profiles into the AbilityParams the
 * tick simulator consumes: baseSpeed (target avg velocity from recency-weighted
 * speed figures scaled to today's par time), earlySpeed/lateSpeed multipliers
 * from pace figures and running style, stamina from distance suitability and
 * closing fractions, variance (inversely related to consistency/confidence),
 * and meet-factor multipliers applied to phase-appropriate parameters.
 *
 * Pure + deterministic: same inputs ⇒ same abilities.
 */

import type {
  AbilityParams,
  Entry,
  HandicapForHorse,
  Horse,
  PastPerformance,
  Race,
  CurrentMeetFactors,
} from '@/contracts'
import type { RunningStyle } from '@/contracts/enums'
import { parTimeFor, nearestDistance } from '@/data'

/** Map handicapping + entrant data → AbilityParams (PRD §7.2). */
export function mapAbilities(args: {
  race: Race
  meet: CurrentMeetFactors
  entry: Entry
  horse: Horse
  handicap: HandicapForHorse
  performances: PastPerformance[]
}): AbilityParams {
  const { race, meet, entry, horse, handicap, performances } = args

  // ── baseSpeed: target avg velocity (furlongs/sec) ──────────────────────
  // Recency-weighted speed figure → today's par time → target velocity.
  const par = parTimeFor(nearestDistance(race.distanceFurlongs), race.classLevel) ?? 70
  // Higher speed component (B) → faster than par. B is 0–100, ~50 = par.
  const speedComp = handicap.components.find((c) => c.component === 'B')?.score ?? 50
  // A 10-point B edge ≈ ~1.5s faster over the par time.
  const targetTime = par * (1 - (speedComp - 50) / 100 * 0.04)
  const baseSpeed = race.distanceFurlongs / targetTime

  // ── earlySpeed / lateSpeed multipliers from style + pace component ─────
  const styleBase: Record<RunningStyle, { early: number; late: number }> = {
    E: { early: 1.08, late: 0.94 },
    EP: { early: 1.04, late: 0.98 },
    P: { early: 0.96, late: 1.04 },
    S: { early: 0.90, late: 1.10 },
  }
  const sb = styleBase[horse.runningStyle]
  // Adjust by the pace component (C) — a horse with a high C fit runs its style well.
  const paceComp = handicap.components.find((c) => c.component === 'C')?.score ?? 50
  const paceAdj = (paceComp - 50) / 100 // -0.5..+0.5
  const earlySpeed = sb.early + paceAdj * 0.05
  const lateSpeed = sb.late - paceAdj * 0.05

  // ── stamina from distance suitability + closing fractions ──────────────
  const distSuitability = performances.filter(
    (p) => Math.abs(p.distanceFurlongs - race.distanceFurlongs) <= 1.5,
  ).length / Math.max(1, performances.length)
  const avgClosingFraction = performances
    .filter((p) => p.closingFractionSec !== undefined)
    .map((p) => p.closingFractionSec ?? 13)
  const closeScore = avgClosingFraction.length
    ? 1 - Math.min(1, Math.max(0, (avgClosingFraction.reduce((a, b) => a + b, 0) / avgClosingFraction.length - 12) / 3))
    : 0.5
  const stamina = clamp(0.7 + distSuitability * 0.25 + closeScore * 0.15, 0.5, 1.2)

  // ── variance: inversely related to consistency + confidence ────────────
  const confidence = handicap.confidence / 100
  const consistencyComp = handicap.components.find((c) => c.component === 'A')?.score ?? 50
  const consistency = consistencyComp / 100
  const variance = clamp(0.15 + (1 - confidence) * 0.25 + (1 - consistency) * 0.10, 0.05, 0.5)

  // ── meet-factor multipliers ────────────────────────────────────────────
  const postBias = meet.postBias.byPost[Math.min(7, Math.max(0, entry.postPosition - 1))] ?? 1
  const isEarlySpeed = horse.runningStyle === 'E' || horse.runningStyle === 'EP'
  const styleBias = isEarlySpeed ? meet.surfaceBias.frontRunner : meet.surfaceBias.closer
  // Wind multiplier: favored wind helps early-speed styles.
  let windMultiplier = 1
  if (meet.favoredWindDirection && race.windDirection === meet.favoredWindDirection) {
    windMultiplier = isEarlySpeed
      ? 1 + meet.windEffectStrength * (race.windSpeedMph / 30)
      : 1 - meet.windEffectStrength * (race.windSpeedMph / 30)
  }
  // Connections multiplier (jockey + trainer hot/cold blended).
  const jf = meet.jockeyForm.find((f) => f.name.toLowerCase() === entry.jockey.toLowerCase())?.hotColdFactor ?? 1
  const tf = meet.trainerForm.find((f) => f.name.toLowerCase() === entry.trainer.toLowerCase())?.hotColdFactor ?? 1
  const connectionsMultiplier = (jf + tf) / 2

  return {
    programNumber: entry.programNumber,
    horseId: horse.id,
    runningStyle: horse.runningStyle,
    baseSpeed,
    earlySpeed,
    lateSpeed,
    stamina,
    variance,
    energyReserve0: 1.0,
    postBiasMultiplier: postBias,
    windMultiplier,
    surfaceStyleMultiplier: styleBias,
    connectionsMultiplier,
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
