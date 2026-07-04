/**
 * TRS PastPerformance validation (PRD §5.5, edge cases E1–E5, NFR-5).
 *
 * Two-stage:
 *  1. Structural: parse with `pastPerformanceSchema` (zod) — catches missing
 *     required fields, bad enums, out-of-range numbers.
 *  2. Business rules (§5.5): call/finish positions ≤ fieldSize, fractional
 *     times strictly increasing and ≤ final, final-time plausibility window,
 *     winner-implies-zero-margin, no future raceDate.
 *
 * Returns an itemized issue list. `severity: 'error'` ⇒ ok:false; `'warning'`
 * keeps ok:true but is surfaced to the user. The engine never silently
 * fabricates values (§6.6, AT-4).
 */

import { pastPerformanceSchema } from '@/contracts/schemas'
import type {
  PastPerformance,
  ValidatePastPerformance,
  ValidationIssue,
} from '@/contracts'
import { nearestDistance, timeBoundsFor } from '@/data'

/** Today's date as YYYY-MM-DD (overridable for tests via setToday). */
let todayOverride: string | null = null
export function setToday(iso: string | null): void {
  todayOverride = iso
}
function todayIso(): string {
  return todayOverride ?? new Date().toISOString().slice(0, 10)
}

/** Map a zod issue path to a dot-field string. */
function fieldOf(path: PropertyKey[]): string {
  return path.length === 0 ? '<root>' : path.map(String).join('.')
}

/**
 * Validate a single PastPerformance record (PRD §5.5 + edge cases E1–E5).
 * Input is `unknown` so callers can pass raw CSV/form data.
 */
export const validatePastPerformance: ValidatePastPerformance = ((
  pp: unknown,
) => {
  const issues: ValidationIssue[] = []

  // ── Stage 1: structural (zod) ──────────────────────────────────────────
  const parsed = pastPerformanceSchema.safeParse(pp)
  if (!parsed.success) {
    for (const zissue of parsed.error.issues) {
      issues.push({
        row: 0,
        field: fieldOf(zissue.path),
        message: zissue.message,
        severity: 'error',
      })
    }
    return { ok: false, issues }
  }
  const v = parsed.data

  // ── Stage 2: business rules (§5.5) ─────────────────────────────────────
  const add = (
    field: string,
    message: string,
    severity: 'error' | 'warning' = 'error',
  ) => issues.push({ row: 0, field, message, severity })

  // E1: call positions + finish position ≤ fieldSize.
  const calls = [
    ['callPositions.start', v.callPositions.start],
    ['callPositions.quarter', v.callPositions.quarter],
    ['callPositions.half', v.callPositions.half],
    ['callPositions.stretch', v.callPositions.stretch],
    ['callPositions.finish', v.callPositions.finish],
    ['finishPosition', v.finishPosition],
  ] as const
  for (const [field, pos] of calls) {
    if (pos > v.fieldSize) {
      add(field, `${field} (${pos}) exceeds fieldSize (${v.fieldSize}).`)
    }
  }

  // Fractional times strictly increasing and all ≤ finalTimeSec.
  const fr = v.fractionalTimes
  const ordered: Array<[string, number | undefined]> = [
    ['fractionalTimes.quarterSec', fr.quarterSec],
    ['fractionalTimes.halfSec', fr.halfSec],
    ['fractionalTimes.sixFurlongSec', fr.sixFurlongSec],
    ['fractionalTimes.stretchSec', fr.stretchSec],
  ]
  let prev: number | undefined
  for (const [field, sec] of ordered) {
    if (sec === undefined) {
      prev = undefined // a gap breaks strict adjacency comparison
      continue
    }
    if (sec >= v.finalTimeSec) {
      add(field, `${field} (${sec}) must be < finalTimeSec (${v.finalTimeSec}).`)
    }
    if (prev !== undefined && sec <= prev) {
      add(field, `${field} (${sec}) must be > previous fractional (${prev}).`)
    }
    prev = sec
  }

  // Final-time plausibility window (§5.5): validate against per-distance bounds.
  const distKey = nearestDistance(v.distanceFurlongs)
  const bounds = timeBoundsFor(distKey)
  if (bounds) {
    const [min, max] = bounds
    if (v.finalTimeSec < min || v.finalTimeSec > max) {
      add(
        'finalTimeSec',
        `finalTimeSec (${v.finalTimeSec}) is outside the plausible window [${min}, ${max}] for ~${distKey}f.`,
      )
    }
  }

  // Winner must have zero margin and zero beaten-at-finish (§5.5).
  if (v.finishPosition === 1) {
    if (v.marginLengths !== 0) {
      add(
        'marginLengths',
        `finishPosition is 1 (winner) but marginLengths is ${v.marginLengths}; winners have margin 0.`,
      )
    }
    if (v.beatenLengthsAtCalls.finish !== 0) {
      add(
        'beatenLengthsAtCalls.finish',
        `finishPosition is 1 but beatenLengthsAtCalls.finish is ${v.beatenLengthsAtCalls.finish}; winners are not beaten at the wire.`,
      )
    }
  }

  // No future raceDate (§5.5).
  if (v.raceDate > todayIso()) {
    add('raceDate', `raceDate (${v.raceDate}) is in the future (today ${todayIso()}).`)
  }

  // E1 warning: fewer than 5 performances is a project-level concern, but a
  // single record missing fractional times / speed figure lowers confidence
  // (E2) — flag here as a warning so the UI can badge it.
  if (!v.speedFigure) {
    add(
      'speedFigure',
      'No speedFigure; one will be computed via §6.2 and labelled "computed".',
      'warning',
    )
  }

  const hasError = issues.some((i) => i.severity === 'error')
  return {
    ok: !hasError,
    value: hasError ? undefined : (v as PastPerformance),
    issues,
  }
}) satisfies ValidatePastPerformance

/** Flatten an issue list into a single human-readable string for UI display. */
export function summarizeIssues(issues: ValidationIssue[]): string {
  if (issues.length === 0) return 'No issues.'
  return issues
    .map((i) => `[${i.severity}] ${i.field}: ${i.message}`)
    .join('\n')
}
