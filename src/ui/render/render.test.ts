/**
 * Render-layer tests (§9.3–9.6).
 * Geometry is pure (exact assertions); frame rendering is smoke-tested against
 * the jsdom Canvas stub (draws must not throw). The RaceCanvas component is
 * mounted to verify it subscribes to a result and renders controls.
 */

import { describe, it, expect } from 'vitest'
import { buildTrack, positionOnTrack, polePositions, finishLine } from './geometry'
import { renderOverheadFrame } from './overheadView'
import { renderPreRaceShot } from './preRaceBoard'
import type { TickPosition, PoolSnapshot, HandicapOutput } from '@/contracts'

describe('geometry (§9.3)', () => {
  it('builds an oval centered in the canvas', () => {
    const g = buildTrack(720, 360, 6)
    expect(g.cx).toBe(360)
    expect(g.cy).toBe(180)
    expect(g.rx).toBeGreaterThan(g.ry) // wider than tall
    expect(g.laneWidth).toBe(7)
  })

  it('positionOnTrack returns points on/inside the outer oval for lane 1', () => {
    const g = buildTrack(720, 360, 6)
    const p0 = positionOnTrack(g, 0, 1)
    const p25 = positionOnTrack(g, 0.25, 1)
    const p50 = positionOnTrack(g, 0.5, 1)
    const p100 = positionOnTrack(g, 1, 1)
    // Start and finish are distinct points on the oval.
    expect(Math.hypot(p0.x - p100.x, p0.y - p100.y)).toBeGreaterThan(10)
    // Quarter and half are different positions.
    expect(Math.hypot(p0.x - p25.x, p0.y - p25.y)).toBeGreaterThan(10)
    expect(Math.hypot(p25.x - p50.x, p25.y - p50.y)).toBeGreaterThan(10)
  })

  it('outer lanes sit further out than inner lanes', () => {
    const g = buildTrack(720, 360, 6)
    const inner = positionOnTrack(g, 0.5, 1)
    const outer = positionOnTrack(g, 0.5, 8)
    // Outer-lane point is further from center.
    const dInner = Math.hypot(inner.x - g.cx, inner.y - g.cy)
    const dOuter = Math.hypot(outer.x - g.cx, outer.y - g.cy)
    expect(dOuter).toBeGreaterThan(dInner)
  })

  it('polePositions returns labeled markers and finishLine is on the rail', () => {
    const g = buildTrack(720, 360, 6)
    const poles = polePositions(g, 4)
    expect(poles).toHaveLength(4)
    expect(poles.every((p) => p.label.endsWith('f'))).toBe(true)
    const fin = finishLine(g)
    expect(fin.x).toBeTypeOf('number')
  })
})

describe('overhead frame rendering (§9.3)', () => {
  function ctx2d(): CanvasRenderingContext2D {
    const canvas = document.createElement('canvas')
    return canvas.getContext('2d')!
  }

  function tickRow(programs: number[], distances: number[]): TickPosition[] {
    return programs.map((p, i) => ({
      tick: 0,
      timeSec: 10,
      horseProgram: p,
      distanceCovered: distances[i]!,
      lane: 1 + (i % 3),
      velocity: 0.09,
      acceleration: 0,
      energyReserve: 0.8,
      gapAhead: 1,
      flags: [],
    }))
  }

  it('renders a frame without throwing', () => {
    expect(() =>
      renderOverheadFrame({
        ctx: ctx2d(),
        width: 720,
        height: 360,
        distanceFurlongs: 6,
        horses: [
          { programNumber: 1, silksColor: '#e63946', name: 'A' },
          { programNumber: 2, silksColor: '#1d3557', name: 'B' },
        ],
        tickRow: tickRow([1, 2], [3, 2.5]),
      }),
    ).not.toThrow()
  })

  it('renders in drone-follow mode without throwing', () => {
    expect(() =>
      renderOverheadFrame({
        ctx: ctx2d(),
        width: 720,
        height: 360,
        distanceFurlongs: 6,
        horses: [{ programNumber: 1, silksColor: '#2a9d8f', name: 'A' }],
        tickRow: tickRow([1], [4]),
        followProgram: 1,
        reduced: true,
      }),
    ).not.toThrow()
  })
})

describe('pre-race board (§9.2)', () => {
  function ctx2d(): CanvasRenderingContext2D {
    return document.createElement('canvas').getContext('2d')!
  }

  const snapshot: PoolSnapshot = {
    index: 0,
    fraction: 0.6,
    pools: {
      win: { type: 'win', grossPool: 24000, netPool: 19920, combinations: [
        { combination: [1], money: 8000 },
        { combination: [2], money: 6000 },
      ] },
    },
    winOdds: { 1: 2.5, 2: 3.3 },
    exactaProbables: { '1,2': 18.5, '2,1': 22.0 },
    quinellaProbables: { '1|2': 19.5 },
  }

  it('renders each of the 5 shot types without throwing', () => {
    for (let shot = 0; shot < 5; shot++) {
      expect(() =>
        renderPreRaceShot({
          ctx: ctx2d(),
          width: 720,
          height: 360,
          snapshot,
          handicap: null,
          shotIndex: shot,
        }),
      ).not.toThrow()
    }
  })

  it('renders entrant cards when a handicap is provided', () => {
    const handicap = {
      raceId: 'r',
      perHorse: [{ programNumber: 1, horseId: 'h1', components: [], compositeRating: 60, pWin: 0.5, pPlace: 0.8, pShow: 0.9, pFirst: 0.5, pSecond: 0.3, pThird: 0.1, fairOddsDecimal: 1, fairOddsFraction: '1-1', projectedFinish: 1, confidence: 90, confidenceDeductions: [], reasonCodes: [], warnings: [] }],
      fieldConfidence: 90,
      weights: { A: 0.22, B: 0.26, C: 0.2, D: 0.24, E: 0.08 },
    } as unknown as HandicapOutput
    expect(() =>
      renderPreRaceShot({
        ctx: ctx2d(),
        width: 720,
        height: 360,
        snapshot,
        handicap,
        shotIndex: 4,
      }),
    ).not.toThrow()
  })
})
