/**
 * Horses screen — manage horses in the active project (FR-2.1–2.7).
 * AI generation, CSV import, manual entry, list with provenance badges +
 * insufficient-data flag (E1). Persists changes back to the project.
 */

import { useRef, useState } from 'react'
import { useTrsStore } from '@/state/store'
import { saveProject } from '@/persistence/repo'
import { generateAiHorse } from '@/ingestion/aiGenerator'
import { importCsv, generateCsvTemplate } from '@/ingestion/csv'
import { emptyHorseDraft, emptyPastPerformanceDraft } from '@/ingestion/manual'
import { createRng, generateSeed } from '@/core/rng'
import type { AiArchetype, Horse, PastPerformance, Provenance } from '@/contracts'
import { Card, Chip, Empty, Silks } from '@/ui/components/primitives'

export function HorsesScreen() {
  const project = useTrsStore((s) => s.project)
  const openProject = useTrsStore((s) => s.openProject)
  const [archetype, setArchetype] = useState<AiArchetype>('average')
  const [msg, setMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  if (!project) return null

  const persist = (horses: Horse[]) => {
    const updated = { ...project, horses }
    openProject(updated)
    void saveProject(updated)
  }

  const handleGenerate = (count: number) => {
    const rng = createRng(generateSeed())
    const newHorses: Horse[] = []
    for (let i = 0; i < count; i++) {
      const { horse } = generateAiHorse({
        surface: 'dirt',
        distanceFurlongs: 6,
        classLevel: 'allowance',
        archetype,
        rng,
        todayIso: new Date().toISOString().slice(0, 10),
      })
      newHorses.push(horse)
    }
    persist([...project.horses, ...newHorses])
    setMsg(`Generated ${count} ${archetype} horse(s).`)
  }

  const handleAddManual = () => {
    const today = new Date().toISOString().slice(0, 10)
    const draft = emptyHorseDraft('manual') as Horse
    draft.name = `New Horse ${project.horses.length + 1}`
    draft.pastPerformances = [emptyPastPerformanceDraft('manual', today) as PastPerformance]
    persist([...project.horses, draft])
    setMsg('Added a manual horse — fill in its past performances below.')
  }

  const handleCsv = async (file: File) => {
    const text = await file.text()
    const report = importCsv(text)
    if (report.valid.length === 0) {
      setMsg(`CSV import: no valid rows. ${report.issues[0]?.message ?? ''}`)
      return
    }
    // Group into horses (reuse existing or create new by name).
    const byName = new Map(project.horses.map((h) => [h.name, h]))
    for (const [name, pps] of report.byHorse) {
      const existing = byName.get(name)
      if (existing) {
        byName.set(name, { ...existing, pastPerformances: [...existing.pastPerformances, ...pps] })
      } else {
        byName.set(name, {
          ...emptyHorseDraft('csv'),
          name,
          pastPerformances: pps,
        } as Horse)
      }
    }
    persist([...byName.values()])
    setMsg(`Imported ${report.valid.length} performances for ${report.byHorse.size} horse(s).`)
  }

  const handleRemove = (id: string) => {
    persist(project.horses.filter((h) => h.id !== id))
  }

  const downloadTemplate = () => {
    const blob = new Blob([generateCsvTemplate()], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'trs-csv-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="col">
      <Card title="Add Horses">
        <div className="grid2">
          <div className="card" style={{ padding: 12 }}>
            <h2 style={{ fontSize: 15 }}>AI-Generated</h2>
            <div className="row">
              <label className="muted">Archetype</label>
              <select value={archetype} onChange={(e) => setArchetype(e.target.value as AiArchetype)}>
                <option value="star">Star</option>
                <option value="solid">Solid</option>
                <option value="average">Average</option>
                <option value="longshot">Longshot</option>
                <option value="random">Random</option>
              </select>
              <button className="primary" onClick={() => handleGenerate(1)}>+1</button>
              <button className="primary" onClick={() => handleGenerate(8)}>+8 (full field)</button>
            </div>
          </div>
          <div className="card" style={{ padding: 12 }}>
            <h2 style={{ fontSize: 15 }}>Manual / CSV</h2>
            <div className="row">
              <button onClick={handleAddManual}>Manual horse</button>
              <button onClick={() => fileRef.current?.click()}>Import CSV</button>
              <button onClick={downloadTemplate}>Download template</button>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleCsv(f)
                  e.target.value = ''
                }}
              />
            </div>
          </div>
        </div>
        {msg && <p className="muted" style={{ marginTop: 8 }}>{msg}</p>}
      </Card>

      <Card title={`Horses (${project.horses.length})`}>
        {project.horses.length === 0 ? (
          <Empty>No horses yet. Generate AI horses or import a CSV above.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th></th><th>Name</th><th>Style</th><th>PPs</th><th>Provenance</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {project.horses.map((h) => {
                const insufficient = h.pastPerformances.length < 5
                return (
                  <tr key={h.id}>
                    <td><Silks color={h.silksColor} name={h.name} /></td>
                    <td>{h.name}</td>
                    <td>{h.runningStyle}</td>
                    <td className="num">{h.pastPerformances.length}</td>
                    <td><Chip kind={h.provenance === 'ai_generated' ? 'ai' : undefined}>{provLabel(h.provenance)}</Chip></td>
                    <td>
                      {insufficient ? (
                        <Chip kind="warn">Insufficient data ({h.pastPerformances.length}/5)</Chip>
                      ) : (
                        <Chip kind="good">Ready</Chip>
                      )}
                    </td>
                    <td><button className="danger tap" onClick={() => handleRemove(h.id)}>Delete</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

function provLabel(p: Provenance): string {
  return { manual: 'Manual', csv: 'CSV', ai_generated: 'AI' }[p]
}
