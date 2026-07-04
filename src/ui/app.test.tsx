/**
 * Phase 4A UI integration test — renders the full App and drives the
 * user-facing flow: create project → generate AI horses → set up race →
 * run → see results. Verifies the UI↔store↔engine wiring through the DOM.
 *
 * Uses fake-indexeddb so persistence works under jsdom. Canvas rendering
 * (Phase 4B) is stubbed in tests/setup.ts.
 */

import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import App from '@/App'
import { useTrsStore } from '@/state/store'
import { wipeAll } from '@/persistence/repo'

beforeEach(async () => {
  await wipeAll()
  useTrsStore.getState().closeProject()
  useTrsStore.getState().clearError()
})

describe('App — full UI flow', () => {
  it('shows the simulation-only disclaimer on load (AT-16)', () => {
    render(<App />)
    expect(screen.getByText(/Simulation only/i)).toBeInTheDocument()
    expect(screen.getByText('Thoroughbred Race Simulator')).toBeInTheDocument()
  })

  it('renders the section tabs', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Projects' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'How the Model Works' })).toBeInTheDocument()
  })

  it('creates a project and navigates to it', async () => {
    render(<App />)
    const nameInput = screen.getByLabelText('Project name')
    fireEvent.change(nameInput, { target: { value: 'Test Stable' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    // After creation, the Horses screen should be shown.
    await waitFor(() => {
      expect(screen.getByText('Add Horses')).toBeInTheDocument()
    })
  })
})

describe('App — How the Model Works (AT-6)', () => {
  it('renders the fixed blend weights from model_weights_v1', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'How the Model Works' }))
    await waitFor(() => {
      expect(screen.getByText(/Blend Weights/)).toBeInTheDocument()
      // 0.22 → 22%
      expect(screen.getByText('22%')).toBeInTheDocument()
    })
  })
})

describe('App — end-to-end race via UI', () => {
  it('renders handicapping, betting, and results screens for a populated race', async () => {
    // Set up the project + race + 8 horses directly via the store (the DOM
    // flow for horse generation + dropdown entries is exercised by the
    // store.test.ts integration tests; here we verify the SCREENS render the
    // engine output correctly).
    const { createProject } = await import('@/persistence/repo')
    const { generateAiHorse } = await import('@/ingestion/aiGenerator')
    const { createRng } = await import('@/core/rng')
    const { v4: uuid } = await import('uuid')
    const { neutralMeet } = await import('@/data')
    type Race = import('@/contracts').Race

    const project = createProject('E2E UI')
    const rng = createRng('e2e-seed')
    const horses = Array.from({ length: 8 }, (_, i) =>
      generateAiHorse({
        surface: 'dirt',
        distanceFurlongs: 6,
        classLevel: 'allowance',
        archetype: i === 0 ? 'star' : i === 7 ? 'longshot' : 'average',
        rng,
        todayIso: '2026-07-01',
      }).horse,
    )
    project.horses = horses
    const race: Race = {
      id: uuid(),
      name: 'E2E Race',
      trackCode: 'SA',
      surface: 'dirt',
      distanceFurlongs: 6,
      condition: 'fast',
      classLevel: 'allowance',
      weather: 'clear',
      windDirection: 'N',
      windSpeedMph: 0,
      date: '2026-07-01',
      meetFactorsId: neutralMeet.id,
      entries: horses.map((h, i) => ({
        horseId: h.id,
        postPosition: i + 1,
        programNumber: i + 1,
        jockey: h.defaultJockey,
        trainer: h.defaultTrainer,
        weightCarriedLbs: 120,
        scratched: false,
      })),
      status: 'draft',
    }
    project.races = [race]

    render(<App />)
    // Open the prepared project.
    act(() => useTrsStore.getState().openProject(project))
    act(() => useTrsStore.getState().selectRace(race.id))
    // advance to pre_race so betting is open
    act(() => useTrsStore.setState({ presentation: 'pre_race' }))

    // Handicapping screen shows the analysis (AT-3 in UI).
    fireEvent.click(screen.getByRole('button', { name: 'Handicapping' }))
    await waitFor(() => {
      expect(screen.getByText('Handicapping Analysis')).toBeInTheDocument()
    })

    // Betting screen + run the race.
    fireEvent.click(screen.getByRole('button', { name: 'Betting' }))
    await waitFor(() => expect(screen.getByText(/Hypothetical Bets/)).toBeInTheDocument())
    const runBtn = screen.getByRole('button', { name: /Load the gate/i })
    act(() => fireEvent.click(runBtn))

    // Results screen renders the official result + text fallback (FR-6.3/6.5).
    await waitFor(() => {
      expect(screen.getByText('Official Result')).toBeInTheDocument()
    })
    expect(screen.getByText(/Winner:/i)).toBeInTheDocument()
    // Seed is echoed (chip in the replay card).
    expect(screen.getAllByText(/seed:/i).length).toBeGreaterThan(0)
  })
})
