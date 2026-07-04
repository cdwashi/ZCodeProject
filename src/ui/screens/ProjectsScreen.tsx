/**
 * Projects screen — create / open / delete local projects (FR-1.1, §10).
 * Local-first; each project is one IndexedDB record.
 */

import { useEffect, useState } from 'react'
import type { Project } from '@/contracts'
import { Card, Empty } from '@/ui/components/primitives'
import { exportToJson, importFromJson } from '@/persistence/exportImport'
import { listProjects, saveProject } from '@/persistence/repo'

export function ProjectsScreen({
  onOpen,
  onNew,
  onDelete,
}: {
  onOpen: (p: Project) => void
  onNew: (name: string) => void
  onDelete: (id: string) => void
}) {
  const [projects, setProjects] = useState<Project[]>([])
  const [newName, setNewName] = useState('')
  const [importMsg, setImportMsg] = useState<string | null>(null)

  const refresh = async () => {
    setProjects(await listProjects())
  }
  useEffect(() => {
    void refresh()
  }, [])

  const handleNew = () => {
    const name = newName.trim() || 'Untitled Project'
    void onNew(name)
    setNewName('')
  }

  const handleExport = (p: Project) => {
    const json = exportToJson(p)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${p.name.replace(/\s+/g, '-').toLowerCase()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImport = async (file: File) => {
    const text = await file.text()
    const result = importFromJson(text)
    if (!result.ok || !result.project) {
      setImportMsg(`Import failed: ${result.issues[0]?.message ?? 'invalid file'}`)
      return
    }
    await saveProject(result.project)
    setImportMsg(`Imported "${result.project.name}".`)
    void refresh()
  }

  return (
    <div className="col">
      <Card title="New Project">
        <div className="row">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Project name"
            aria-label="Project name"
            onKeyDown={(e) => e.key === 'Enter' && handleNew()}
          />
          <button className="primary" onClick={handleNew}>Create</button>
        </div>
      </Card>

      <Card title="Saved Projects">
        {projects.length === 0 ? (
          <Empty>No saved projects yet. Create one above to get started.</Empty>
        ) : (
          <table>
            <thead>
              <tr><th>Name</th><th>Horses</th><th>Updated</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="num">{p.horses.length}</td>
                  <td className="muted">{p.updatedAt}</td>
                  <td>
                    <div className="row">
                      <button className="primary tap" onClick={() => onOpen(p)}>Open</button>
                      <button onClick={() => handleExport(p)}>Export</button>
                      <button className="danger tap" onClick={() => void onDelete(p.id)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Import Project">
        <input
          type="file"
          accept="application/json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleImport(f)
          }}
          aria-label="Import project JSON"
        />
        {importMsg && <p className="muted">{importMsg}</p>}
      </Card>
    </div>
  )
}
