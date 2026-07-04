/**
 * TRS handicapping shared helpers (PRD §6).
 *
 * Small pure utilities used by Components A–E and the blender. Kept here so
 * each component module stays focused on its §6 subsection.
 */

import type { ClassLevel, RunningStyle } from '@/contracts/enums'
import { CLASS_LEVEL_ORDER } from '@/contracts/enums'
import type { PastPerformance, CurrentMeetFactors } from '@/contracts'
import { baseParFor, parTimeFor, nearestDistance } from '@/data'

/** Days between two YYYY-MM-DD dates (b - a); negative if b is earlier. */
export function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00Z').getTime()
  const db = new Date(b + 'T00:00:00Z').getTime()
  return Math.round((db - da) / 86_400_000)
}

/** Sort a horse's performances oldest→newest by raceDate (returns a copy). */
export function chronological(pps: PastPerformance[]): PastPerformance[] {
  return [...pps].sort((a, b) => (a.raceDate < b.raceDate ? -1 : a.raceDate > b.raceDate ? 1 : 0))
}

/** Days since the most recent performance, relative to `today`. */
export function daysSinceLastRace(pps: PastPerformance[], today: string): number {
  if (pps.length === 0) return Infinity
  const sorted = chronological(pps)
  return Math.max(0, daysBetween(sorted[sorted.length - 1]!.raceDate, today))
}

/** Win percentage over the record (0–1). */
export function winRate(pps: PastPerformance[]): number {
  if (pps.length === 0) return 0
  return pps.filter((p) => p.finishPosition === 1).length / pps.length
}

/** In-the-money (1st–3rd) percentage over the record (0–1). */
export function itmRate(pps: PastPerformance[]): number {
  if (pps.length === 0) return 0
  return pps.filter((p) => p.finishPosition <= 3).length / pps.length
}

/** Ordinal class rank (0–8) from §5.1. */
export function classRank(cls: ClassLevel): number {
  return CLASS_LEVEL_ORDER[cls]
}

/**
 * Classify a horse's running style from call positions if its declared style
 * is absent or needs confirmation (PRD §5.6 rule, reused in §6.3):
 * an E horse is 1st–3rd at the first call in ≥ 60% of records.
 */
export function classifyStyle(
  pps: PastPerformance[],
  declared?: RunningStyle,
): RunningStyle {
  if (pps.length >= 3 && declared) return declared // trust declared style with enough data
  if (pps.length === 0) return declared ?? 'P'
  // Infer from average first-call position.
  const avgFirstCall =
    pps.reduce((a, p) => a + p.callPositions.quarter, 0) / pps.length
  const avgStretch = pps.reduce((a, p) => a + p.callPositions.stretch, 0) / pps.length
  if (avgFirstCall <= 2.2) return 'E'
  if (avgFirstCall <= 3.5) return 'EP'
  if (avgStretch <= 3.5) return 'P'
  return 'S'
}

/** Look up a jockey/trainer hot-cold factor (1.00 if name absent → neutral). */
export function connectionFactor(
  form: CurrentMeetFactors['jockeyForm'],
  name: string,
): number {
  if (!name) return 1.0
  const match = form.find((f) => f.name.toLowerCase() === name.toLowerCase())
  return match?.hotColdFactor ?? 1.0
}

/**
 * Compute a speed figure per §6.2 if the record lacks one, else use it.
 * `fig = basePar(dist,cls) − 2.2·(finalTimeSec − parTime(dist,cls)) − trackVariant`,
 * clamped 0–130. Returns the figure plus a flag if it was imputed.
 */
export function resolveSpeedFigure(
  pp: PastPerformance,
): { figure: number; imputed: boolean } {
  if (pp.speedFigure !== undefined) return { figure: pp.speedFigure, imputed: false }
  const dist = nearestDistance(pp.distanceFurlongs)
  const base = baseParFor(dist, pp.classLevel)
  const par = parTimeFor(dist, pp.classLevel)
  if (base === undefined || par === undefined) return { figure: 80, imputed: true }
  const raw =
    base - 2.2 * (pp.finalTimeSec - par) - pp.trackVariant
  return { figure: Math.max(0, Math.min(130, Math.round(raw))), imputed: true }
}

/** Linear-interpolate a value within [lo,hi] → [0,100]. */
export function lerpToScore(x: number, lo: number, hi: number): number {
  if (hi === lo) return 50
  const t = (x - lo) / (hi - lo)
  return Math.max(0, Math.min(100, t * 100))
}

/** Slope of the last n numeric values (positive = improving). */
export function trend(values: number[]): number {
  if (values.length < 2) return 0
  const n = values.length
  const xs = values.map((_, i) => i)
  const meanX = xs.reduce((a, b) => a + b, 0) / n
  const meanY = values.reduce((a, b) => a + b, 0) / n
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - meanX) * (values[i]! - meanY)
    den += (xs[i]! - meanX) ** 2
  }
  return den === 0 ? 0 : num / den
}
