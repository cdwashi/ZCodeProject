/**
 * TRS track geometry for the overhead Canvas view (§9.3).
 *
 * A standard oval with a chute as needed for the distance. Maps a horse's
 * (distanceCovered, lane) into (x, y) canvas coordinates, plus pole/finish
 * positions. Geometry is deterministic given the same canvas size + distance.
 */

export interface TrackGeom {
  /** Canvas width/height the geometry was computed for. */
  width: number
  height: number
  /** Center of the oval. */
  cx: number
  cy: number
  /** Oval semi-axes (outer rail). */
  rx: number
  ry: number
  /** Lane width (for the 8 lanes). */
  laneWidth: number
  /** Total race distance in furlongs. */
  distanceFurlongs: number
  /** Start offset along the perimeter (chute), in [0,1) of the lap. */
  startOffset: number
}

/** Build the oval geometry for a given canvas size + race distance (§9.3). */
export function buildTrack(width: number, height: number, distanceFurlongs: number): TrackGeom {
  const cx = width / 2
  const cy = height / 2
  // Oval fills ~80% of the canvas, wider than tall (a typical dirt oval).
  const rx = width * 0.42
  const ry = height * 0.36
  const laneWidth = 7 // px per lane
  // A chute offsets the start for distances that don't begin exactly at the wire.
  // Simplified: one full lap ≈ 8f, so a 6f race starts 2f "ahead" around the track.
  const lapFurlongs = 8
  const startOffset = ((lapFurlongs - distanceFurlongs) / lapFurlongs + 1) % 1
  return { width, height, cx, cy, rx, ry, laneWidth, distanceFurlongs, startOffset }
}

/**
 * Map a horse's progress (0..1 of the race) + lane (1..8) into (x, y).
 * Progress is measured along the outer rail from the start line. The race
 * covers `distance/lapFurlongs` of the oval (a 6f race = 0.75 laps), so
 * progress=1 lands at the wire, NOT back at the start.
 */
export function positionOnTrack(
  geom: TrackGeom,
  progress: number, // 0..1 of total race distance
  lane: number, // 1..8
): { x: number; y: number } {
  // Fraction of the oval swept by the full race (one lap ≈ 8f).
  const lapFurlongs = 8
  const raceLaps = geom.distanceFurlongs / lapFurlongs
  const t = (geom.startOffset + progress * raceLaps) * Math.PI * 2
  const laneOffset = (lane - 1) * geom.laneWidth
  const effRx = geom.rx + laneOffset
  const effRy = geom.ry + laneOffset
  const x = geom.cx + effRx * Math.sin(t)
  const y = geom.cy - effRy * Math.cos(t)
  return { x, y }
}

/** Pole (quarter-marker) positions around the oval, for visual labels (§9.3). */
export function polePositions(geom: TrackGeom, count = 4): Array<{ x: number; y: number; label: string }> {
  const poles: Array<{ x: number; y: number; label: string }> = []
  for (let i = 0; i < count; i++) {
    const progress = i / count
    const { x, y } = positionOnTrack(geom, progress, 1)
    poles.push({ x, y, label: `${Math.round(progress * geom.distanceFurlongs)}f` })
  }
  return poles
}

/** The finish-line position on the outer rail. */
export function finishLine(geom: TrackGeom): { x: number; y: number } {
  // Finish is at the wire (progress = 1, the end of the race).
  return positionOnTrack(geom, 1, 1)
}
