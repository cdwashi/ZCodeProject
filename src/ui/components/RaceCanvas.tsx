/**
 * TRS RaceCanvas — live race + replay viewer (§9.3–9.6, AT-14, AT-15).
 *
 * Hosts the Canvas and drives the animation loop. In live mode it advances
 * through the simulation's position table tick-by-tick as it completes; in
 * replay mode it plays back the saved position table (never re-simulating,
 * §9.6/AT-15). Supports the overhead↔drone toggle, mid-race horse switch,
 * pause/resume, and 0.5×/1×/2×/4× speeds. Honors prefers-reduced-motion by
 * defaulting to reduced-animation mode (§9.7, NFR-4).
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import type { RaceResult, TickPosition } from '@/contracts'
import { renderOverheadFrame } from '@/ui/render/overheadView'
import type { RenderHorse } from '@/ui/render/overheadView'

export type ViewMode = 'overhead' | 'drone'
export type Speed = 0.5 | 1 | 2 | 4

// Re-export so screens can import RenderHorse from here if preferred.
export type { RenderHorse }

export interface RaceCanvasProps {
  result: RaceResult
  horses: RenderHorse[]
  distanceFurlongs: number
  /** Live mode: ticks may still be arriving. Replay: full table present. */
  mode: 'live' | 'replay'
  /** Default followed horse (drone view). Defaults to the favorite = program of winner. */
  initialFollow?: number
  /**
   * Fired once when the live animation reaches the wire. The host uses this to
   * advance the presentation machine (live_race → official_result), which is the
   * transition that computes payouts + bet settlements (§9.1). Only invoked in
   * live mode; replay never re-triggers it.
   */
  onComplete?: () => void
}

const TICK_MS = 100 // base 0.1s per tick (§7.3)

export function RaceCanvas({ result, horses, distanceFurlongs, mode, initialFollow, onComplete }: RaceCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<ViewMode>('overhead')
  const [follow, setFollow] = useState<number>(initialFollow ?? result.officialOrder[0] ?? 1)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState<Speed>(1)
  const [tick, setTick] = useState(0)
  const [reduced, setReduced] = useState(
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  )
  const tickRef = useRef(0)
  // Guards against firing onComplete more than once per live race. Reset when a
  // new result arrives (new race or merged payouts).
  const completedRef = useRef(false)
  useEffect(() => {
    completedRef.current = false
  }, [result])

  const totalTicks = result.positionTable.length

  const draw = useCallback(
    (t: number) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const row = result.positionTable[t]
      if (!row) return
      renderOverheadFrame({
        ctx,
        width: canvas.width,
        height: canvas.height,
        distanceFurlongs,
        horses,
        tickRow: row,
        followProgram: view === 'drone' ? follow : undefined,
        reduced,
      })
      // Running-order strip (top of screen, §9.3).
      drawRunningOrder(ctx, canvas.width, row)
    },
    [result, distanceFurlongs, horses, view, follow, reduced],
  )

  // Animation loop.
  useEffect(() => {
    if (!playing) {
      draw(tickRef.current)
      return
    }
    let raf = 0
    let last = performance.now()
    let acc = 0
    const interval = TICK_MS / speed
    const step = (now: number) => {
      acc += now - last
      last = now
      while (acc >= interval) {
        acc -= interval
        if (tickRef.current < totalTicks - 1) {
          tickRef.current++
          setTick(tickRef.current)
        } else {
          setPlaying(false)
          // Live race reached the wire → conclude it (compute payouts, §9.1).
          if (!completedRef.current) {
            completedRef.current = true
            onComplete?.()
          }
          return
        }
      }
      draw(tickRef.current)
      if (playing) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, totalTicks, draw])

  // Redraw on view/follow/reduced change without advancing.
  useEffect(() => {
    draw(tickRef.current)
  }, [view, follow, reduced, draw])

  const restart = () => {
    tickRef.current = 0
    setTick(0)
    setPlaying(true)
  }

  const currentTime = result.positionTable[tick]?.[0]?.timeSec ?? 0
  const phase = phaseFor(tick, result.positionTable, distanceFurlongs)

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        width={720}
        height={360}
        style={{ width: '100%', maxWidth: 720, display: 'block', background: '#1a2410' }}
        aria-label="Race animation"
        role="img"
      />
      <div className="spread" style={{ padding: 10, flexWrap: 'wrap', gap: 8 }}>
        <span className="mono">{currentTime.toFixed(1)}s {phase && `· ${phase}`}</span>
        <span className="muted">tick {tick + 1}/{totalTicks}</span>
      </div>
      <div className="row" style={{ padding: '0 10px 10px', flexWrap: 'wrap', gap: 6 }}>
        <button onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Resume'}</button>
        <button onClick={restart}>Restart</button>
        {([0.5, 1, 2, 4] as Speed[]).map((s) => (
          <button key={s} className={speed === s ? 'primary' : ''} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
        <button className={view === 'overhead' ? 'primary' : ''} onClick={() => setView('overhead')}>
          Overhead
        </button>
        <button className={view === 'drone' ? 'primary' : ''} onClick={() => setView('drone')}>
          Drone follow
        </button>
        <label className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} />
          Reduced motion
        </label>
      </div>
      {view === 'drone' && (
        <div className="row" style={{ padding: '0 10px 10px', flexWrap: 'wrap', gap: 4 }}>
          <span className="muted">Follow:</span>
          {horses.map((h) => (
            <button
              key={h.programNumber}
              className={`tap${follow === h.programNumber ? ' primary' : ''}`}
              style={{ width: 40 }}
              onClick={() => setFollow(h.programNumber)}
            >
              {h.programNumber}
            </button>
          ))}
        </div>
      )}
      {mode === 'replay' && (
        <p className="muted" style={{ padding: '0 10px 10px', fontSize: 12 }}>
          Replay renders from the saved position table — no re-simulation (AT-15).
        </p>
      )}
    </div>
  )
}

/** Draw the persistent running-order strip at the top (§9.3). */
function drawRunningOrder(ctx: CanvasRenderingContext2D, width: number, row: TickPosition[]): void {
  const ranked = [...row].sort((a, b) => b.distanceCovered - a.distanceCovered)
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.fillRect(0, 0, width, 24)
  ctx.font = 'bold 13px ui-monospace, monospace'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f3f4f6'
  const label = ranked.map((p) => p.horseProgram).join('  ')
  ctx.fillText(label, 10, 12)
  ctx.textBaseline = 'alphabetic'
}

/** Return a phase label for the current tick (§9.3 markers). */
function phaseFor(
  tick: number,
  table: TickPosition[][],
  distanceFurlongs: number,
): string | null {
  const row = table[tick]
  if (!row || row.length === 0) return null
  const leader = [...row].sort((a, b) => b.distanceCovered - a.distanceCovered)[0]!
  const frac = leader.distanceCovered / distanceFurlongs
  if (tick <= 2) return "They're off!"
  if (frac >= 1) return 'Wire!'
  if (frac >= 0.85) return 'Into the stretch!'
  if (frac >= 0.5) return 'Half-mile call'
  if (frac >= 0.25) return 'First quarter'
  return null
}
