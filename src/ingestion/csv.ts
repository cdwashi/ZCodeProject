/**
 * TRS CSV import (PRD §5.5).
 *
 * A minimal RFC-4180-ish CSV parser (quoted fields, escaped quotes, CRLF/LF)
 * plus the importer that turns rows into validated PastPerformance records
 * grouped by horse name. Headers use dot-flattening
 * (e.g. `callPositions.start`, `fractionalTimes.quarterSec`).
 *
 * Duplicate detection (§5.5, E4): within one horse, a second row sharing
 * raceDate + trackCode + raceNumber is flagged and skipped.
 */

import { v4 as uuid } from 'uuid'
import type {
  CsvImportReport,
  ImportCsv,
  PastPerformance,
  Provenance,
  ValidationIssue,
} from '@/contracts'
import { validatePastPerformance } from './validation'

// ── CSV template headers (PRD §5.5) ────────────────────────────────────────
export const CSV_TEMPLATE_HEADERS: readonly string[] = [
  'horseName',
  'provenance',
  'raceDate',
  'trackCode',
  'raceNumber',
  'distanceFurlongs',
  'surface',
  'trackCondition',
  'classLevel',
  'purse',
  'fieldSize',
  'weather',
  'windDirection',
  'windSpeedMph',
  'trackVariant',
  'postPosition',
  'saddleCloth',
  'weightCarriedLbs',
  'equipment',
  'medication',
  'morningLineOdds',
  'finalOdds',
  'callPositions.start',
  'callPositions.quarter',
  'callPositions.half',
  'callPositions.stretch',
  'callPositions.finish',
  'beatenLengthsAtCalls.quarter',
  'beatenLengthsAtCalls.half',
  'beatenLengthsAtCalls.stretch',
  'beatenLengthsAtCalls.finish',
  'fractionalTimes.quarterSec',
  'fractionalTimes.halfSec',
  'fractionalTimes.sixFurlongSec',
  'fractionalTimes.stretchSec',
  'finalTimeSec',
  'finishPosition',
  'marginLengths',
  'speedFigure',
  'pacePar.earlyPaceFig',
  'pacePar.latePaceFig',
  'closingFractionSec',
  'tripComment',
  'troubleFlags',
] as const

/** Return the downloadable template CSV (header + 3 example rows). */
export function generateCsvTemplate(): string {
  const header = CSV_TEMPLATE_HEADERS.join(',')
  const row = (vals: Record<string, string>) =>
    CSV_TEMPLATE_HEADERS.map((h) => {
      const raw = vals[h] ?? ''
      // Quote if it contains a comma, quote, or newline.
      if (/[",\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`
      return raw
    }).join(',')

  const example1 = row({
    horseName: 'Speed Demon',
    provenance: 'csv',
    raceDate: '2026-05-20',
    trackCode: 'SA',
    raceNumber: '4',
    distanceFurlongs: '6',
    surface: 'dirt',
    trackCondition: 'fast',
    classLevel: 'allowance',
    purse: '42000',
    fieldSize: '8',
    weather: 'clear',
    windDirection: 'NW',
    windSpeedMph: '8',
    trackVariant: '2',
    postPosition: '1',
    saddleCloth: '1',
    weightCarriedLbs: '118',
    equipment: 'L',
    morningLineOdds: '5-2',
    finalOdds: '2.6',
    'callPositions.start': '1',
    'callPositions.quarter': '1',
    'callPositions.half': '1',
    'callPositions.stretch': '1',
    'callPositions.finish': '1',
    'beatenLengthsAtCalls.finish': '0',
    'fractionalTimes.quarterSec': '22.3',
    'fractionalTimes.halfSec': '45.1',
    'fractionalTimes.sixFurlongSec': '57.8',
    finalTimeSec: '69.3',
    finishPosition: '1',
    marginLengths: '0',
    speedFigure: '98',
    tripComment: 'Clear early, led throughout',
    troubleFlags: 'none',
  })
  const example2 = row({
    horseName: 'Speed Demon',
    provenance: 'csv',
    raceDate: '2026-04-18',
    trackCode: 'SA',
    raceNumber: '7',
    distanceFurlongs: '6',
    surface: 'dirt',
    trackCondition: 'fast',
    classLevel: 'allowance',
    fieldSize: '7',
    postPosition: '3',
    weightCarriedLbs: '120',
    finalOdds: '3.4',
    'callPositions.start': '2',
    'callPositions.quarter': '1',
    'callPositions.half': '1',
    'callPositions.stretch': '1',
    'callPositions.finish': '1',
    'beatenLengthsAtCalls.finish': '0',
    'fractionalTimes.quarterSec': '22.6',
    'fractionalTimes.halfSec': '45.4',
    'fractionalTimes.sixFurlongSec': '58.5',
    finalTimeSec: '70.6',
    finishPosition: '1',
    marginLengths: '0',
    speedFigure: '97',
    tripComment: 'Dueled early, drew off',
    troubleFlags: 'pace_duel',
  })
  const example3 = row({
    horseName: 'Late Closer',
    provenance: 'csv',
    raceDate: '2026-05-22',
    trackCode: 'CD',
    raceNumber: '5',
    distanceFurlongs: '8',
    surface: 'dirt',
    trackCondition: 'fast',
    classLevel: 'allowance',
    fieldSize: '9',
    postPosition: '5',
    weightCarriedLbs: '122',
    'callPositions.start': '6',
    'callPositions.quarter': '5',
    'callPositions.half': '4',
    'callPositions.stretch': '3',
    'callPositions.finish': '1',
    'beatenLengthsAtCalls.finish': '0',
    'fractionalTimes.quarterSec': '23.4',
    'fractionalTimes.halfSec': '47.2',
    'fractionalTimes.sixFurlongSec': '71.5',
    finalTimeSec: '96.2',
    finishPosition: '1',
    marginLengths: '0',
    speedFigure: '94',
    tripComment: 'Wide trip, closed well',
    troubleFlags: 'wide_trip',
  })
  return [header, example1, example2, example3].join('\n')
}

// ── parser ─────────────────────────────────────────────────────────────────
/** Parse CSV text into rows of string cells. Handles quotes per RFC-4180. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  // Normalize line endings.
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else {
      if (ch === '"') {
        inQuotes = true
      } else if (ch === ',') {
        row.push(field)
        field = ''
      } else if (ch === '\n') {
        row.push(field)
        rows.push(row)
        row = []
        field = ''
      } else {
        field += ch
      }
    }
  }
  // Flush the last field/row if there's pending content.
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  // Drop fully-empty trailing rows.
  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

/** Set a value at a dot-path inside a nested object, creating intermediates. */
function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.')
  let cursor: Record<string, unknown> = obj
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!
    if (cursor[key] === undefined || typeof cursor[key] !== 'object') {
      cursor[key] = {}
    }
    cursor = cursor[key] as Record<string, unknown>
  }
  cursor[parts[parts.length - 1]!] = value
}

/**
 * Coerce a raw string cell into a typed value for the PP schema:
 *  - '' → omit (undefined)
 *  - 'true'/'false' → boolean
 *  - comma-list under troubleFlags → string[]
 *  - numeric → number
 */
function coerce(field: string, raw: string): unknown {
  if (raw === '') return undefined
  if (field === 'troubleFlags') {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== 'none')
  }
  if (raw === 'true') return true
  if (raw === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw)
  return raw
}

/** Import + validate CSV text into horses' performances (PRD §5.5). */
export const importCsv: ImportCsv = (csvText: string): CsvImportReport => {
  const issues: ValidationIssue[] = []
  const valid: PastPerformance[] = []
  const byHorse = new Map<string, PastPerformance[]>()

  const rows = parseCsv(csvText)
  if (rows.length === 0) {
    issues.push({
      row: 0,
      field: '<root>',
      message: 'CSV is empty.',
      severity: 'error',
    })
    return { valid, byHorse, issues }
  }

  const headers = rows[0]!.map((h) => h.trim())
  const hasHorseName = headers.includes('horseName')
  if (!hasHorseName) {
    issues.push({
      row: 1,
      field: 'horseName',
      message: 'Required column "horseName" is missing from the CSV header.',
      severity: 'error',
    })
    // Can't group without horseName; abort grouping but still report.
    return { valid, byHorse, issues }
  }

  // Track seen raceDate+trackCode+raceNumber per horse for E4 duplicate detection.
  const seenKeys = new Map<string, Set<string>>()

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]!
    const rowNum = r + 1 // header is row 1, first data row is row 2
    if (cells.every((c) => c === '')) continue // skip blank rows

    const rawObj: Record<string, unknown> = {}
    const rawStrings: Record<string, string> = {}
    headers.forEach((h, i) => {
      const raw = cells[i] ?? ''
      rawStrings[h] = raw
      const coerced = coerce(h, raw)
      if (coerced !== undefined) setPath(rawObj, h, coerced)
    })

    const horseName = String(rawStrings['horseName'] ?? '').trim()
    if (!horseName) {
      issues.push({
        row: rowNum,
        field: 'horseName',
        message: 'Row is missing a horseName value.',
        severity: 'error',
      })
      continue
    }

    // Provenance defaults to 'csv' if absent (the import source).
    if (rawObj.provenance === undefined) {
      rawObj.provenance = 'csv' satisfies Provenance
    }
    // CSV rows naturally lack an id and import timestamp; assign them here so
    // the record satisfies the PastPerformance schema.
    if (rawObj.id === undefined) rawObj.id = uuid()
    if (rawObj.importedAt === undefined) {
      rawObj.importedAt = new Date().toISOString().slice(0, 10)
    }

    const result = validatePastPerformance(rawObj)
    if (!result.ok || !result.value) {
      for (const iss of result.issues) {
        issues.push({ ...iss, row: rowNum })
      }
      continue
    }
    // Carry warnings through too (non-blocking).
    for (const iss of result.issues) {
      if (iss.severity === 'warning') issues.push({ ...iss, row: rowNum })
    }

    const pp = result.value

    // E4 duplicate detection within this horse.
    const key = `${pp.raceDate}|${pp.trackCode}|${pp.raceNumber}`
    let seen = seenKeys.get(horseName)
    if (!seen) {
      seen = new Set()
      seenKeys.set(horseName, seen)
    }
    if (seen.has(key)) {
      issues.push({
        row: rowNum,
        field: 'raceDate',
        message: `Duplicate performance for "${horseName}" (${pp.raceDate} ${pp.trackCode} #${pp.raceNumber}); skipped.`,
        severity: 'warning',
      })
      continue
    }
    seen.add(key)

    valid.push(pp)
    const list = byHorse.get(horseName)
    if (list) list.push(pp)
    else byHorse.set(horseName, [pp])
  }

  return { valid, byHorse, issues }
}
