/**
 * TRS pre-race board Canvas renderer (§9.2, AT-14).
 *
 * Alternating full-screen "shots" cycling the pool snapshots so the user
 * watches the money come in. Each snapshot advances one shot:
 *   1. Tote board (win odds + pool totals)
 *   2. Win-pool money per horse (bars)
 *   3. Exacta probable-payout grid
 *   4. Quinella probable-payout grid
 *   5. Entrant cards (silks, program, jockey/trainer, model probability, confidence)
 */

import type { PoolSnapshot, HandicapOutput } from '@/contracts'

export interface PreRaceShotInput {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  snapshot: PoolSnapshot
  handicap: HandicapOutput | null
  /** Which shot type 0–4 (§9.2). */
  shotIndex: number
}

/** Render one pre-race board shot (§9.2). */
export function renderPreRaceShot(input: PreRaceShotInput): void {
  const { ctx, width, height, snapshot, shotIndex } = input
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#0f1419'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#f3f4f6'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.textBaseline = 'top'

  const header = SHOT_HEADERS[shotIndex % SHOT_HEADERS.length]!
  const pct = `${Math.round(snapshot.fraction * 100)}%`
  ctx.fillText(`${header}  —  pools at ${pct}`, 20, 16)

  switch (shotIndex % 5) {
    case 0:
      drawToteBoard(input)
      break
    case 1:
      drawWinPoolBars(input)
      break
    case 2:
      drawProbableGrid(input, 'exacta')
      break
    case 3:
      drawProbableGrid(input, 'quinella')
      break
    case 4:
      drawEntrantCards(input)
      break
  }
}

const SHOT_HEADERS = [
  'Tote Board — Win Odds',
  'Win Pool — Money Per Horse',
  'Exacta (Perfecta) Probables',
  'Quinella Probables',
  'Entrant Cards',
] as const

/** Shot 1: tote board with win odds + pool totals. */
function drawToteBoard(input: PreRaceShotInput): void {
  const { ctx, snapshot } = input
  const programs = Object.keys(snapshot.winOdds).map(Number).sort((a, b) => a - b)
  ctx.font = '14px ui-monospace, monospace'
  let y = 56
  for (const p of programs) {
    const odds = snapshot.winOdds[p]!
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(`#${p}`, 30, y)
    ctx.fillStyle = '#d7d2df'
    ctx.fillText(`${odds.toFixed(1)}-1`, 90, y)
    y += 22
  }
  const totals = poolTotalsText(snapshot)
  ctx.fillStyle = '#8a92a0'
  ctx.fillText(totals, 30, y + 12)
}

/** Shot 2: win-pool money per horse as horizontal bars. */
function drawWinPoolBars(input: PreRaceShotInput): void {
  const { ctx, width, snapshot } = input
  const win = snapshot.pools.win
  if (!win) return
  const max = Math.max(...win.combinations.map((c) => c.money), 1)
  ctx.font = '12px ui-monospace, monospace'
  let y = 60
  for (const c of win.combinations) {
    const prog = c.combination[0]!
    const barW = (c.money / max) * (width - 160)
    ctx.fillStyle = '#8a92a0'
    ctx.fillText(`#${prog}`, 30, y)
    ctx.fillStyle = '#d4a017'
    ctx.fillRect(70, y + 2, barW, 14)
    ctx.fillStyle = '#d7d2df'
    ctx.fillText(`$${Math.round(c.money).toLocaleString()}`, 76 + barW, y)
    y += 22
  }
}

/** Shots 3 & 4: exacta/quinella probable-payout grids. */
function drawProbableGrid(input: PreRaceShotInput, type: 'exacta' | 'quinella'): void {
  const { ctx, width, snapshot } = input
  const probables = type === 'exacta' ? snapshot.exactaProbables : snapshot.quinellaProbables
  const keys = Object.keys(probables).sort()
  ctx.font = '12px ui-monospace, monospace'
  const colW = (width - 60) / 3
  let y = 60
  keys.forEach((key, i) => {
    const col = i % 3
    const row = Math.floor(i / 3)
    const x = 30 + col * colW
    ctx.fillStyle = '#8a92a0'
    const label = type === 'exacta' ? key : key.replace('|', '/')
    ctx.fillText(label, x, y + row * 22)
    ctx.fillStyle = '#4ade80'
    ctx.fillText(`$${probables[key]!.toFixed(2)}`, x + 70, y + row * 22)
  })
}

/** Shot 5: entrant cards (silks, program, model probability, confidence). */
function drawEntrantCards(input: PreRaceShotInput): void {
  const { ctx, width, snapshot, handicap } = input
  if (!handicap) return
  const programs = Object.keys(snapshot.winOdds).map(Number).sort((a, b) => a - b)
  ctx.font = '13px system-ui, sans-serif'
  const colW = (width - 60) / 2
  programs.forEach((p, i) => {
    const h = handicap.perHorse.find((x) => x.programNumber === p)
    if (!h) return
    const col = i % 2
    const row = Math.floor(i / 2)
    const x = 30 + col * colW
    const y = 60 + row * 60
    // Silks swatch.
    ctx.fillStyle = '#d4a017'
    ctx.fillRect(x, y, 14, 14)
    ctx.fillStyle = '#f3f4f6'
    ctx.fillText(`#${p}  ${(h.pWin * 100).toFixed(1)}%`, x + 22, y)
    ctx.fillStyle = '#8a92a0'
    ctx.font = '11px system-ui, sans-serif'
    ctx.fillText(`confidence ${h.confidence}`, x + 22, y + 16)
    ctx.font = '13px system-ui, sans-serif'
  })
}

/** One-line pool totals summary. */
function poolTotalsText(snapshot: PoolSnapshot): string {
  const parts: string[] = []
  for (const [type, pool] of Object.entries(snapshot.pools)) {
    if (pool) parts.push(`${type}: $${Math.round(pool.grossPool).toLocaleString()}`)
  }
  return parts.join('   ')
}
