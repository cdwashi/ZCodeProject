/**
 * Race Setup screen — define the race + add/scratch entries (FR-3.1–3.5).
 * Edits flow through the store; the store re-handicaps on change.
 */

import { useState } from 'react'
import { v4 as uuid } from 'uuid'
import { useTrsStore } from '@/state/store'
import { saveProject } from '@/persistence/repo'
import type { Race, Surface, ClassLevel, Weather, WindDirection } from '@/contracts'
import { CONDITION_DIRT, CONDITION_TURF, CLASS_LEVEL, WIND_DIRECTION } from '@/contracts/enums'
import { neutralMeet } from '@/data'
import { Card, Chip, Empty, Silks } from '@/ui/components/primitives'

const SURFACES: Surface[] = ['dirt', 'turf', 'synthetic']
const WEATHERS: Weather[] = ['clear', 'overcast', 'rain']
const DISTANCES = [4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 12]

export function RaceSetupScreen() {
  const project = useTrsStore((s) => s.project)
  const runtime = useTrsStore((s) => s.runtime)
  const selectRace = useTrsStore((s) => s.selectRace)
  const setRace = useTrsStore((s) => s.setRace)
  const addEntry = useTrsStore((s) => s.addEntry)
  const scratchEntry = useTrsStore((s) => s.scratchEntry)
  const [pickedHorse, setPickedHorse] = useState('')

  if (!project) return null

  const race = project.races.find((r) => r.id === runtime.raceId) ?? null

  const ensureRace = (): Race => {
    if (race) return race
    const today = new Date().toISOString().slice(0, 10)
    const newRace: Race = {
      id: uuid(),
      name: 'New Race',
      trackCode: 'SA',
      surface: 'dirt',
      distanceFurlongs: 6,
      condition: 'fast',
      classLevel: 'allowance',
      weather: 'clear',
      windDirection: 'N',
      windSpeedMph: 0,
      date: today,
      meetFactorsId: neutralMeet.id,
      entries: [],
      status: 'draft',
    }
    return newRace
  }

  const update = (patch: Partial<Race>) => {
    if (!race) {
      const r = ensureRace()
      setRace({ ...r, ...patch })
      selectRace(r.id)
      return
    }
    setRace({ ...race, ...patch })
    // persist project after store updates
    setTimeout(() => {
      void saveProject(useTrsStore.getState().project!)
    }, 0)
  }

  const handleSelectOrCreate = () => {
    if (race) {
      selectRace(race.id)
    } else {
      const r = ensureRace()
      setRace(r)
      selectRace(r.id)
    }
  }

  const handleAddEntry = () => {
    if (!pickedHorse || !race) return
    const horse = project.horses.find((h) => h.id === pickedHorse)
    if (!horse) return
    addEntry(horse.id, horse.defaultJockey, horse.defaultTrainer, 120)
    setTimeout(() => void saveProject(useTrsStore.getState().project!), 0)
    setPickedHorse('')
  }

  const eligibleHorses = project.horses.filter(
    (h) => !race?.entries.some((e) => e.horseId === h.id),
  )
  const starters = race?.entries.filter((e) => !e.scratched).length ?? 0

  return (
    <div className="col">
      <Card
        title="Race Definition"
        actions={race ? <Chip kind={starters >= 4 ? 'good' : 'warn'}>{starters} starters</Chip> : undefined}
      >
        {!race ? (
          <Empty>
            <p>No race selected.</p>
            <button className="primary" onClick={handleSelectOrCreate}>Create a race</button>
          </Empty>
        ) : (
          <div className="col">
            <div className="grid2">
              <label>Name <input value={race.name} onChange={(e) => update({ name: e.target.value })} /></label>
              <label>Track code <input value={race.trackCode} onChange={(e) => update({ trackCode: e.target.value })} /></label>
              <label>Surface
                <select value={race.surface} onChange={(e) => update({ surface: e.target.value as Surface })}>
                  {SURFACES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label>Distance
                <select value={race.distanceFurlongs} onChange={(e) => update({ distanceFurlongs: Number(e.target.value) })}>
                  {DISTANCES.map((d) => <option key={d} value={d}>{d}f</option>)}
                </select>
              </label>
              <label>Condition
                <select value={race.condition} onChange={(e) => update({ condition: e.target.value as Race['condition'] })}>
                  {(race.surface === 'turf' ? CONDITION_TURF : CONDITION_DIRT).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>Class
                <select value={race.classLevel} onChange={(e) => update({ classLevel: e.target.value as ClassLevel })}>
                  {CLASS_LEVEL.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>Weather
                <select value={race.weather} onChange={(e) => update({ weather: e.target.value as Weather })}>
                  {WEATHERS.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </label>
              <label>Wind direction
                <select value={race.windDirection} onChange={(e) => update({ windDirection: e.target.value as WindDirection })}>
                  {WIND_DIRECTION.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </label>
              <label>Wind speed (mph) <input type="number" min={0} value={race.windSpeedMph} onChange={(e) => update({ windSpeedMph: Number(e.target.value) })} /></label>
              <label>Date <input type="date" value={race.date} onChange={(e) => update({ date: e.target.value })} /></label>
            </div>
          </div>
        )}
      </Card>

      {race && (
        <Card title={`Entries (${race.entries.length}/8)`}>
          {race.entries.length === 0 ? (
            <Empty>No entries yet. Add horses below.</Empty>
          ) : (
            <table>
              <thead>
                <tr><th>#</th><th>Post</th><th>Horse</th><th>Jockey</th><th>Wt</th><th></th></tr>
              </thead>
              <tbody>
                {race.entries.map((e) => {
                  const horse = project.horses.find((h) => h.id === e.horseId)
                  return (
                    <tr key={e.horseId} style={{ opacity: e.scratched ? 0.5 : 1 }}>
                      <td className="num">{e.programNumber}</td>
                      <td className="num">{e.postPosition}</td>
                      <td>{horse && <Silks color={horse.silksColor} name={horse.name} />} {horse?.name ?? '—'} {e.scratched && <Chip kind="bad">scratched</Chip>}</td>
                      <td>{e.jockey}</td>
                      <td className="num">{e.weightCarriedLbs}</td>
                      <td>{!e.scratched && <button className="danger tap" onClick={() => { scratchEntry(e.horseId); setTimeout(() => void saveProject(useTrsStore.getState().project!), 0) }}>Scratch</button>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          {eligibleHorses.length > 0 && race.entries.length < 8 && (
            <div className="row" style={{ marginTop: 12 }}>
              <select value={pickedHorse} onChange={(e) => setPickedHorse(e.target.value)}>
                <option value="">Select a horse…</option>
                {eligibleHorses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <button className="primary" onClick={handleAddEntry} disabled={!pickedHorse}>Add entry</button>
            </div>
          )}
          {starters < 4 && race.entries.length > 0 && (
            <p className="chip warn" style={{ marginTop: 8, display: 'inline-block' }}>
              Need at least 4 starters to run (currently {starters}).
            </p>
          )}
        </Card>
      )}
    </div>
  )
}
