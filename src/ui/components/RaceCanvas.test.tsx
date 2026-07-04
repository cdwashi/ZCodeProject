/**
 * RaceCanvas component test (§9.3–9.6, AT-14, AT-15).
 * Mounts the canvas with a synthetic result and verifies the controls
 * (overhead/drone toggle, speeds, pause, horse selector) render and that the
 * animation loop starts without throwing under the jsdom Canvas stub.
 */

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RaceCanvas } from './RaceCanvas'
import type { RaceResult } from '@/contracts'

// rAF is stubbed in tests/setup.ts to fire via setTimeout; keep this test
// independent of real timing by just checking initial render + control clicks.

function syntheticResult(): RaceResult {
  return {
    raceId: 'r1',
    seed: 'deadbeef',
    officialOrder: [1, 2, 3],
    marginsLengths: [0, 1, 2],
    finalTimeSec: 70.2,
    fractionalTimes: { quarterSec: 22.4, halfSec: 45.6 },
    eventLog: [],
    positionTable: [
      [
        { tick: 0, timeSec: 0.1, horseProgram: 1, distanceCovered: 0.01, lane: 1, velocity: 0.09, acceleration: 0, energyReserve: 1, gapAhead: 0, flags: [] },
        { tick: 0, timeSec: 0.1, horseProgram: 2, distanceCovered: 0.009, lane: 2, velocity: 0.085, acceleration: 0, energyReserve: 1, gapAhead: 0.1, flags: [] },
        { tick: 0, timeSec: 0.1, horseProgram: 3, distanceCovered: 0.008, lane: 3, velocity: 0.08, acceleration: 0, energyReserve: 1, gapAhead: 0.2, flags: [] },
      ],
      [
        { tick: 1, timeSec: 0.2, horseProgram: 1, distanceCovered: 0.02, lane: 1, velocity: 0.09, acceleration: 0, energyReserve: 0.99, gapAhead: 0, flags: [] },
        { tick: 1, timeSec: 0.2, horseProgram: 2, distanceCovered: 0.018, lane: 2, velocity: 0.085, acceleration: 0, energyReserve: 0.99, gapAhead: 0.1, flags: [] },
        { tick: 1, timeSec: 0.2, horseProgram: 3, distanceCovered: 0.016, lane: 3, velocity: 0.08, acceleration: 0, energyReserve: 0.99, gapAhead: 0.2, flags: [] },
      ],
    ],
    payouts: { win: [], place: [], show: [], exacta: [], quinella: [], trifecta: [] },
    betSettlements: [],
  }
}

describe('RaceCanvas (§9.3–9.6)', () => {
  it('mounts and renders playback controls', () => {
    render(
      <RaceCanvas
        result={syntheticResult()}
        horses={[
          { programNumber: 1, silksColor: '#e63946', name: 'A' },
          { programNumber: 2, silksColor: '#1d3557', name: 'B' },
          { programNumber: 3, silksColor: '#2a9d8f', name: 'C' },
        ]}
        distanceFurlongs={6}
        mode="replay"
      />,
    )
    expect(screen.getByRole('img', { name: 'Race animation' })).toBeInTheDocument()
    expect(screen.getByText('Pause')).toBeInTheDocument()
    expect(screen.getByText('Overhead')).toBeInTheDocument()
    expect(screen.getByText('Drone follow')).toBeInTheDocument()
    // Speeds.
    expect(screen.getByText('0.5×')).toBeInTheDocument()
    expect(screen.getByText('4×')).toBeInTheDocument()
  })

  it('switching to drone view reveals the horse selector (§9.4, AT-14)', async () => {
    const user = userEvent.setup()
    render(
      <RaceCanvas
        result={syntheticResult()}
        horses={[
          { programNumber: 1, silksColor: '#e63946', name: 'A' },
          { programNumber: 2, silksColor: '#1d3557', name: 'B' },
        ]}
        distanceFurlongs={6}
        mode="live"
      />,
    )
    // Initially no follow selector.
    expect(screen.queryByText('Follow:')).not.toBeInTheDocument()
    await user.click(screen.getByText('Drone follow'))
    expect(screen.getByText('Follow:')).toBeInTheDocument()
    // Program-number buttons present + switchable mid-race (FR-6.2).
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('pause/resume and speed buttons are clickable without throwing', async () => {
    const user = userEvent.setup()
    render(
      <RaceCanvas
        result={syntheticResult()}
        horses={[{ programNumber: 1, silksColor: '#e63946', name: 'A' }]}
        distanceFurlongs={6}
        mode="replay"
      />,
    )
    await user.click(screen.getByText('Pause'))
    await user.click(screen.getByText('2×'))
    await user.click(screen.getByText('Restart'))
    // No throw = pass.
    expect(true).toBe(true)
  })

  it('replay mode shows the no-re-simulation note (§9.6, AT-15)', () => {
    render(
      <RaceCanvas
        result={syntheticResult()}
        horses={[{ programNumber: 1, silksColor: '#e63946', name: 'A' }]}
        distanceFurlongs={6}
        mode="replay"
      />,
    )
    expect(screen.getByText(/no re-simulation/i)).toBeInTheDocument()
  })
})

// Silence the act() warning from the rAF loop in tests.
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number)
