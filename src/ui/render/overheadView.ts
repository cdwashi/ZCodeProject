/**
 * TRS overhead-aerial Canvas renderer (§9.3, AT-14).
 *
 * Draws the oval track + horses as silks-colored icons at their (progress,
 * lane) positions for one tick of the position table. Used by both the live
 * race and replay (replay renders from the stored position table, never
 * re-simulates — §9.6, AT-15).
 *
 * Pure drawing: given a context, geometry, the horses' silks, and a tick row,
 * it renders one frame. The animation loop (in the React component) drives
 * successive ticks.
 */

import type { TickPosition } from '@/contracts'
import { buildTrack, positionOnTrack, polePositions, finishLine } from './geometry'

export interface RenderHorse {
  programNumber: number
  silksColor: string
  name: string
}

export interface OverheadFrameInput {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  distanceFurlongs: number
  horses: RenderHorse[]
  /** The position-table row for the current tick (one TickPosition per horse). */
  tickRow: TickPosition[]
  /** Optional followed-horse program (drone view uses a centered subset). */
  followProgram?: number
  /** Reduced-animation mode simplifies sprites (§9.7). */
  reduced?: boolean
}

/** Render one overhead frame (§9.3). */
export function renderOverheadFrame(input: OverheadFrameInput): void {
  const { ctx, width, height, distanceFurlongs, horses, tickRow } = input
  const geom = buildTrack(width, height, distanceFurlongs)

  // Clear + background.
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#1a2410' // turf-ish dark green
  ctx.fillRect(0, 0, width, height)

  // Draw the oval rails (outer + inner).
  drawOval(ctx, geom.cx, geom.cy, geom.rx, geom.ry, '#d8d3c7', 2)
  drawOval(ctx, geom.cx, geom.cy, geom.rx - 8 * geom.laneWidth, geom.ry - 8 * geom.laneWidth, '#8a92a0', 1)

  // Poles (quarter markers) + finish line.
  for (const pole of polePositions(geom)) {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(pole.x, pole.y, 3, 0, Math.PI * 2)
    ctx.fill()
    if (!input.reduced) {
      ctx.fillStyle = '#8a92a0'
      ctx.font = '10px ui-monospace, monospace'
      ctx.fillText(pole.label, pole.x + 5, pole.y + 3)
    }
  }
  const fin = finishLine(geom)
  ctx.strokeStyle = '#f87171'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(fin.x - 6, fin.y - 6)
  ctx.lineTo(fin.x + 6, fin.y + 6)
  ctx.stroke()

  // Horses.
  const byProgram = new Map(horses.map((h) => [h.programNumber, h]))
  for (const pos of tickRow) {
    const horse = byProgram.get(pos.horseProgram)
    if (!horse) continue
    const progress = Math.min(1, pos.distanceCovered / distanceFurlongs)
    const { x, y } = positionOnTrack(geom, progress, pos.lane)
    drawHorseIcon(ctx, x, y, horse.silksColor, horse.programNumber, input.followProgram === horse.programNumber, input.reduced ?? false)
  }
}

/** Draw a filled oval outline. */
function drawOval(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string, lineWidth: number): void {
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.stroke()
}

/** Draw a horse icon: silks-colored circle with the program number. */
function drawHorseIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  program: number,
  followed: boolean,
  reduced: boolean,
): void {
  const r = followed ? 11 : 9
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = followed ? 3 : 1.5
  ctx.strokeStyle = followed ? '#fbbf24' : '#111'
  ctx.stroke()
  if (!reduced) {
    ctx.fillStyle = contrastText(color)
    ctx.font = 'bold 10px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(program), x, y)
    ctx.textAlign = 'start'
    ctx.textBaseline = 'alphabetic'
  }
}

/** Pick a readable text color (black/white) for a given silks background. */
function contrastText(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#fff'
  const n = parseInt(m[1]!, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.55 ? '#111' : '#fff'
}
