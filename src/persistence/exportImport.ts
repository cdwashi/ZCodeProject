/**
 * TRS project export/import (PRD §10, NFR-5).
 *
 * Export wraps a Project in an ExportFile envelope with a version stamp.
 * Import is ALL-OR-NOTHING: it validates the envelope against the zod schema
 * AND runs referential-integrity checks; any failure returns an itemized
 * issue list and imports nothing. A valid file round-trips losslessly so that
 * a saved result replays identically on another machine (AT-7, AT-15).
 *
 * Provenance (manual/csv/ai_generated) is carried in the data itself and
 * survives export/import (§10 provenance requirement).
 */

import { exportFileSchema, projectSchema } from '@/contracts/schemas'
import type { ExportFile, ImportResult, Project, ValidationIssue } from '@/contracts'

/** Convert a zod error into a list of ValidationIssue (field = joined path). */
function zodIssuesToValidationIssues(
  err: { path: PropertyKey[]; message: string }[],
  row = 0,
): ValidationIssue[] {
  return err.map((e) => ({
    row,
    field: e.path.map(String).join('.') || '<root>',
    message: e.message,
    severity: 'error' as const,
  }))
}

/**
 * Wrap a project in the export envelope and refresh its `updatedAt`
 * (PRD §10). Returns the in-memory object; use exportToJson for the string.
 */
export function serializeProject(project: Project): ExportFile {
  return {
    formatVersion: '1.0',
    exportedAt: new Date().toISOString(),
    project: { ...project, updatedAt: new Date().toISOString().slice(0, 10) },
  }
}

/** Serialize a project to a pretty JSON string (PRD §10). */
export function exportToJson(project: Project): string {
  return JSON.stringify(serializeProject(project), null, 2)
}

/**
 * Referential-integrity checks beyond the zod shape (PRD §10):
 *  - every Entry.horseId exists in project.horses
 *  - every Race.meetFactorsId exists in project.meetFactors
 *  - every Bet references program numbers present in its race's entries
 *  - every RaceResult.raceId exists in project.races
 * Returns issues; empty array when all good.
 */
export function checkReferentialIntegrity(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const horseIds = new Set(project.horses.map((h) => h.id))
  const meetIds = new Set(project.meetFactors.map((m) => m.id))
  const raceIds = new Set(project.races.map((r) => r.id))

  project.races.forEach((race, ri) => {
    if (!meetIds.has(race.meetFactorsId)) {
      issues.push({
        row: 0,
        field: `races[${ri}].meetFactorsId`,
        message: `Race "${race.name}" references meet ${race.meetFactorsId} which is not in project.meetFactors`,
        severity: 'error',
      })
    }
    race.entries.forEach((entry, ei) => {
      if (!horseIds.has(entry.horseId)) {
        issues.push({
          row: 0,
          field: `races[${ri}].entries[${ei}].horseId`,
          message: `Entry in race "${race.name}" references horse ${entry.horseId} which is not in project.horses`,
          severity: 'error',
        })
      }
    })
  })

  project.bets.forEach((bet, bi) => {
    // A bet's selections must be valid program numbers in SOME race.
    // We can't always know which race a bet targets from the Bet schema alone,
    // so we check that every selection appears in at least one race's entries.
    const allPrograms = new Set<number>()
    project.races.forEach((r) =>
      r.entries.forEach((e) => allPrograms.add(e.programNumber)),
    )
    bet.selections.forEach((sel, si) => {
      if (!allPrograms.has(sel)) {
        issues.push({
          row: 0,
          field: `bets[${bi}].selections[${si}]`,
          message: `Bet references program #${sel} which does not appear in any race entry`,
          severity: 'error',
        })
      }
    })
  })

  project.results.forEach((res, ri) => {
    if (!raceIds.has(res.raceId)) {
      issues.push({
        row: 0,
        field: `results[${ri}].raceId`,
        message: `Result references race ${res.raceId} which is not in project.races`,
        severity: 'error',
      })
    }
  })

  return issues
}

/**
 * Validate + import a JSON string. All-or-nothing (PRD §10): on any failure
 * returns { ok:false, issues } and imports nothing. On success returns the
 * typed Project.
 */
export function importFromJson(jsonText: string): ImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return {
      ok: false,
      issues: [
        {
          row: 0,
          field: '<root>',
          message: 'File is not valid JSON.',
          severity: 'error',
        },
      ],
    }
  }

  // Validate the envelope shape + version.
  const envelope = exportFileSchema.safeParse(parsed)
  if (!envelope.success) {
    const issues = zodIssuesToValidationIssues(
      envelope.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
      })),
    )
    // Surface a clearer message for the most common failure: wrong version.
    const ver = (parsed as { formatVersion?: unknown })?.formatVersion
    if (ver && ver !== '1.0') {
      issues.push({
        row: 0,
        field: 'formatVersion',
        message: `Unsupported formatVersion "${ver}". This build of TRS reads "1.0".`,
        severity: 'error',
      })
    }
    return { ok: false, issues }
  }

  // Re-validate the inner project standalone (catches nested issues with
  // clearer field paths than the envelope alone).
  const projectParse = projectSchema.safeParse(envelope.data.project)
  if (!projectParse.success) {
    return {
      ok: false,
      issues: zodIssuesToValidationIssues(
        projectParse.error.issues.map((i) => ({
          path: i.path,
          message: i.message,
        })),
      ),
    }
  }

  const project = projectParse.data
  const refIssues = checkReferentialIntegrity(project)
  if (refIssues.length > 0) {
    return { ok: false, issues: refIssues }
  }

  return { ok: true, project, issues: [] }
}
