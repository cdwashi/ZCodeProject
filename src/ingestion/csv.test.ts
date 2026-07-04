import { describe, it, expect } from 'vitest'
import { importCsv, parseCsv, generateCsvTemplate, CSV_TEMPLATE_HEADERS } from './csv'

const VALID_CSV = `horseName,provenance,raceDate,trackCode,raceNumber,distanceFurlongs,surface,trackCondition,classLevel,fieldSize,trackVariant,postPosition,weightCarriedLbs,callPositions.start,callPositions.quarter,callPositions.half,callPositions.stretch,callPositions.finish,beatenLengthsAtCalls.finish,fractionalTimes.quarterSec,fractionalTimes.halfSec,fractionalTimes.sixFurlongSec,finalTimeSec,finishPosition,marginLengths
Speed Demon,manual,2026-05-20,SA,4,6,dirt,fast,allowance,8,2,1,118,1,1,1,1,1,0,22.3,45.1,57.8,69.3,1,0
Speed Demon,manual,2026-04-18,SA,7,6,dirt,fast,allowance,7,1,3,120,2,1,1,1,1,0,22.6,45.4,58.5,70.6,1,0
Late Closer,manual,2026-05-22,CD,5,8,dirt,fast,allowance,9,0,5,122,6,5,4,3,1,0,23.4,47.2,71.5,96.2,1,0
`

describe('parseCsv', () => {
  it('splits simple rows', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ])
  })

  it('handles quoted fields containing commas', () => {
    const rows = parseCsv('name,note\n"Smith, J",hi')
    expect(rows[1]).toEqual(['Smith, J', 'hi'])
  })

  it('handles escaped quotes', () => {
    const rows = parseCsv('a\n"say ""hi"""')
    expect(rows[1]![0]).toBe('say "hi"')
  })

  it('handles CRLF line endings', () => {
    expect(parseCsv('a,b\r\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

describe('importCsv — happy path (§5.5)', () => {
  it('groups valid rows by horse with no issues', () => {
    const report = importCsv(VALID_CSV)
    expect(report.byHorse.size).toBe(2)
    expect(report.byHorse.has('Speed Demon')).toBe(true)
    expect(report.byHorse.has('Late Closer')).toBe(true)
    expect(report.byHorse.get('Speed Demon')).toHaveLength(2)
    expect(report.valid).toHaveLength(3)
    expect(report.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
  })

  it('coerces numeric and enum fields', () => {
    const report = importCsv(VALID_CSV)
    const pp = report.valid[0]!
    expect(typeof pp.distanceFurlongs).toBe('number')
    expect(pp.surface).toBe('dirt')
    expect(pp.callPositions.quarter).toBe(1)
  })
})

describe('importCsv — error cases (NFR-5, E3, E4)', () => {
  it('missing horseName column is reported', () => {
    const csv = 'raceDate,trackCode\n2026-01-01,SA'
    const report = importCsv(csv)
    expect(report.issues.some((i) => i.field === 'horseName')).toBe(true)
    expect(report.valid).toHaveLength(0)
  })

  it('E4: duplicate raceDate+trackCode+raceNumber within a horse is flagged + skipped', () => {
    const dup = VALID_CSV + 'Speed Demon,manual,2026-05-20,SA,4,6,dirt,fast,allowance,8,0,2,120,2,2,2,2,2,3,22.5,45.5,58,71,2,2\n'
    const report = importCsv(dup)
    expect(report.byHorse.get('Speed Demon')).toHaveLength(2) // 3rd dup skipped
    expect(
      report.issues.some((i) => /Duplicate/.test(i.message) && i.severity === 'warning'),
    ).toBe(true)
  })

  it('invalid rows are skipped with row-level issues', () => {
    // Row 2 has a non-numeric finalTimeSec.
    const bad = 'horseName,raceDate,trackCode,raceNumber,distanceFurlongs,surface,trackCondition,classLevel,fieldSize,trackVariant,postPosition,weightCarriedLbs,callPositions.start,callPositions.quarter,callPositions.half,callPositions.stretch,callPositions.finish,beatenLengthsAtCalls.finish,fractionalTimes.quarterSec,fractionalTimes.halfSec,finalTimeSec,finishPosition,marginLengths\nBad,2026-05-20,SA,4,6,dirt,fast,allowance,8,0,1,120,1,1,1,1,1,0,22,45,NOTANUMBER,1,0\n'
    const report = importCsv(bad)
    expect(report.valid).toHaveLength(0)
    expect(report.issues.length).toBeGreaterThan(0)
  })
})

describe('generateCsvTemplate (§5.5)', () => {
  it('returns a string whose first line is the header row', () => {
    const tpl = generateCsvTemplate()
    const firstLine = tpl.split('\n')[0]!
    const headers = firstLine.split(',')
    expect(headers).toEqual([...CSV_TEMPLATE_HEADERS])
    expect(headers).toContain('horseName')
    expect(headers).toContain('callPositions.start')
  })

  it('contains example rows', () => {
    const tpl = generateCsvTemplate()
    const lines = tpl.split('\n').filter((l) => l.length > 0)
    expect(lines.length).toBeGreaterThanOrEqual(4) // header + 3 examples
    expect(tpl).toContain('Speed Demon')
    expect(tpl).toContain('Late Closer')
  })
})
