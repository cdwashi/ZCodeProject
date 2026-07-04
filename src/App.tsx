/**
 * TRS root component — app shell + view routing (§9.7 responsive layout).
 *
 * Phase 4A: Projects, Horses, Race setup, Handicapping, Betting, Results,
 * plus the "How the model works" page (AT-6) and compliance disclaimers (AT-16).
 * Canvas rendering (overhead/drone/prerace/replay) lands in Phase 4B.
 */

import { useState, useEffect } from 'react'
import { useTrsStore } from '@/state/store'
import { createProject, loadProject, removeProject } from '@/persistence/repo'
import type { Project } from '@/contracts'
import { ProjectsScreen } from '@/ui/screens/ProjectsScreen'
import { HorsesScreen } from '@/ui/screens/HorsesScreen'
import { RaceSetupScreen } from '@/ui/screens/RaceSetupScreen'
import { HandicappingScreen } from '@/ui/screens/HandicappingScreen'
import { BettingScreen } from '@/ui/screens/BettingScreen'
import { ResultsScreen } from '@/ui/screens/ResultsScreen'
import { ModelInfoScreen } from '@/ui/screens/ModelInfoScreen'
import { Disclaimer } from '@/ui/components/primitives'

export type View = 'projects' | 'horses' | 'race' | 'handicap' | 'betting' | 'results' | 'model'

const TABS: Array<{ key: View; label: string; needsProject: boolean }> = [
  { key: 'projects', label: 'Projects', needsProject: false },
  { key: 'horses', label: 'Horses', needsProject: true },
  { key: 'race', label: 'Race Setup', needsProject: true },
  { key: 'handicap', label: 'Handicapping', needsProject: true },
  { key: 'betting', label: 'Betting', needsProject: true },
  { key: 'results', label: 'Results', needsProject: true },
  { key: 'model', label: 'How the Model Works', needsProject: false },
]

function App() {
  const project = useTrsStore((s) => s.project)
  const error = useTrsStore((s) => s.error)
  const clearError = useTrsStore((s) => s.clearError)
  const openProject = useTrsStore((s) => s.openProject)
  const [view, setView] = useState<View>('projects')
  // Track the active project *id* (not the whole object) so navigating to a
  // different view isn't reset on every project mutation (add horse/entry/bet).
  const projectId = project?.id
  const [openedProjectId, setOpenedProjectId] = useState<string | null>(null)
  useEffect(() => {
    // A project just opened (or closed) — jump to horses (or projects).
    if (projectId && projectId !== openedProjectId) {
      setView('horses')
      setOpenedProjectId(projectId)
    } else if (!projectId) {
      setView('projects')
      setOpenedProjectId(null)
    }
  }, [projectId, openedProjectId])

  const handleOpen = async (p: Project) => {
    const loaded = (await loadProject(p.id)) ?? p
    openProject(loaded)
  }
  const handleNew = async (name: string) => {
    const p = createProject(name)
    openProject(p)
  }
  const handleDelete = async (id: string) => {
    await removeProject(id)
  }

  const availableTabs = TABS.filter((t) => !t.needsProject || project)

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>Thoroughbred Race Simulator</h1>
        {project && <span className="muted">{project.name}</span>}
      </header>

      <Disclaimer>Simulation only — no real-money wagering.</Disclaimer>

      {error && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--red)' }} role="alert">
          <div className="spread">
            <span style={{ color: 'var(--red)' }}>{error}</span>
            <button onClick={clearError} aria-label="Dismiss error">Dismiss</button>
          </div>
        </div>
      )}

      <nav className="tabs" style={{ marginTop: 12 }} aria-label="Sections">
        {availableTabs.map((t) => (
          <button
            key={t.key}
            className={view === t.key ? 'active' : ''}
            onClick={() => setView(t.key)}
            aria-current={view === t.key ? 'page' : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main style={{ marginTop: 16 }}>
        {view === 'projects' && (
          <ProjectsScreen onOpen={handleOpen} onNew={handleNew} onDelete={handleDelete} />
        )}
        {view === 'horses' && project && <HorsesScreen />}
        {view === 'race' && project && <RaceSetupScreen />}
        {view === 'handicap' && project && <HandicappingScreen />}
        {view === 'betting' && project && <BettingScreen onProceed={() => setView('results')} />}
        {view === 'results' && project && <ResultsScreen />}
        {view === 'model' && <ModelInfoScreen />}
      </main>
    </div>
  )
}

export default App
