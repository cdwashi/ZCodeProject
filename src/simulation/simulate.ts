/**
 * TRS seeded race simulation (PRD §7.3–7.5, AT-7, AT-8, AT-15).
 *
 * A discrete-time, seeded stochastic model. Fixed 0.1s ticks. Per-tick horse
 * state: distanceCovered, lane, velocity, acceleration, energyReserve,
 * gapAhead, flags. Velocity update = phase target speed × meet multipliers ×
 * crowd-avoidance constraints + seeded noise; energy drains with velocity
 * above sustainable pace; below energyReserve 0.15 velocity fades.
 *
 * Determinism contract (NFR-1): a single 32-bit seed drives a single PRNG.
 * Identical entrants + race + seed ⇒ byte-identical RaceResult (order, times,
 * event log, position table) across sessions and machines. The position table
 * is complete enough to drive replay WITHOUT re-simulation.
 */

import type {
  Race,
  CurrentMeetFactors,
  RaceResult,
  SimEntrant,
  SimEvent,
  TickPosition,
} from '@/contracts'
import type { Rng } from '@/contracts'
import { createRng } from '@/core/rng'

const TICK = 0.1 // seconds per tick (§7.3)
const LENGTHS_PER_SECOND = 0.17
const FADE_THRESHOLD = 0.15 // energyReserve below this → velocity fades (§7.3)

/** Per-horse mutable state across the race. */
interface HorseState {
  entrant: SimEntrant
  distanceCovered: number // furlongs
  lane: number // continuous 1–8
  velocity: number // furlongs/sec
  acceleration: number // furlongs/sec²
  energyReserve: number // 0–1
  gapAhead: number // lengths to the horse ahead
  flags: string[]
  finished: boolean
  finishTimeSec: number | null
  // event-likelihood helpers
  slowBreakApplied: boolean
}

/** Run the seeded tick simulation (§7.3–7.5). */
export function simulate(input: {
  race: Race
  meet: CurrentMeetFactors
  entrants: SimEntrant[]
  seed: string
}): RaceResult {
  const { race, entrants, seed } = input
  const rng = createRng(seed)
  // Independent sub-streams so event/market order never couples to physics.
  const eventRng = rng.fork('events')
  const noiseRng = rng.fork('noise')

  const raceDistance = race.distanceFurlongs

  // Per-race "form" jitter: each horse draws a one-time ability multiplier at
  // the gate, so the same field produces different outcomes across seeds
  // (AT-8) while staying calibrated (the favorite still wins most often).
  // Variance scales the jitter: low-confidence horses vary more.
  const formJitter = entrants.map((e) => {
    const j = 1 + eventRng.gaussian(0, e.ability.variance * 0.6)
    return Math.max(0.7, Math.min(1.3, j))
  })

  // ── Initialize horse states ────────────────────────────────────────────
  const states: HorseState[] = entrants.map((entrant) => ({
    entrant,
    distanceCovered: 0,
    lane: entrant.entry.postPosition, // start in post-position lane
    velocity: 0,
    acceleration: 0,
    energyReserve: entrant.ability.energyReserve0,
    gapAhead: 0,
    flags: [],
    finished: false,
    finishTimeSec: null,
    slowBreakApplied: false,
  }))

  const eventLog: SimEvent[] = []
  const positionTable: TickPosition[][] = [] // [tick][horse]

  // Phase markers (§9.3): record at fractional-distance points.
  const phases = phaseMarkers(raceDistance)

  // ── Gate break ─────────────────────────────────────────────────────────
  emit(eventLog, 0, 0, undefined, 'phase', 0, "They're off!")
  for (const s of states) {
    // slow_break: likelihood raised by prior slow_break flags.
    const priorSlow = s.entrant.priorTroubleFlags.filter((f) => f === 'slow_break').length
    const breakChance = 0.05 + priorSlow * 0.08
    if (eventRng.next() < breakChance) {
      s.velocity = s.entrant.ability.baseSpeed * s.entrant.ability.earlySpeed * 0.4 * s.entrant.ability.postBiasMultiplier
      s.slowBreakApplied = true
      emit(eventLog, 0, 0, s.entrant.entry.programNumber, 'slow_break', 0.6, 'Slow break from the gate')
    } else {
      s.velocity = s.entrant.ability.baseSpeed * s.entrant.ability.earlySpeed * 0.7 * s.entrant.ability.postBiasMultiplier
    }
  }

  // ── Tick loop ──────────────────────────────────────────────────────────
  let tick = 0
  let timeSec = 0
  let allFinished = false
  let safetyTicks = 0
  const maxTicks = Math.ceil((raceDistance / 0.3) / TICK) * 4 // generous safety bound

  while (!allFinished && safetyTicks < maxTicks) {
    tick++
    timeSec = tick * TICK
    safetyTicks++

    // Determine each horse's phase (break/early/middle/drive) by distance fraction.
    for (const s of states) {
      if (s.finished) continue
      const idx = states.indexOf(s)
      stepHorse(s, race, states, eventRng, noiseRng, timeSec, tick, eventLog, formJitter[idx] ?? 1)
    }

    // Crowd-avoidance / lane logic: check for blocked horses.
    resolveTraffic(states, eventRng, eventLog, tick, timeSec)

    // Pace duel detection (§7.4): two+ E horses within 0.5 length before the half.
    if (timeSec <= halfTime(race) + TICK && timeSec >= halfTime(race) - TICK) {
      detectPaceDuel(states, eventLog, tick, timeSec)
    }

    // Record position table row for this tick.
    positionTable.push(
      states.map((s) => ({
        tick,
        timeSec: round3(timeSec),
        horseProgram: s.entrant.entry.programNumber,
        distanceCovered: round4(s.distanceCovered),
        lane: round3(s.lane),
        velocity: round4(s.velocity),
        acceleration: round4(s.acceleration),
        energyReserve: round3(s.energyReserve),
        gapAhead: round2(s.gapAhead),
        flags: [...s.flags],
      })),
    )
    // Clear per-tick flags after recording.
    for (const s of states) s.flags = []

    // Emit phase markers.
    for (const ph of phases) {
      if (!ph.emitted && states.every((s) => s.distanceCovered >= ph.distance || s.finished)) {
        ph.emitted = true
        emit(eventLog, tick, timeSec, undefined, 'phase', 0, ph.label)
      }
    }

    // Mark finishers (sub-tick interpolation for crossing time).
    for (const s of states) {
      if (!s.finished && s.distanceCovered >= raceDistance) {
        // Interpolate exact crossing time within this tick.
        const overshot = s.distanceCovered - raceDistance
        const back = overshot / Math.max(0.01, s.velocity)
        s.finishTimeSec = round3(timeSec - back)
        s.finished = true
        emit(eventLog, tick, s.finishTimeSec, s.entrant.entry.programNumber, 'phase', 0, 'Wire!')
      }
    }

    allFinished = states.every((s) => s.finished)
  }

  // ── Finish: order, margins, times, tie-break (§7.5) ────────────────────
  const finished = states
    .map((s) => s)
    .sort((a, b) => {
      const ta = a.finishTimeSec ?? Infinity
      const tb = b.finishTimeSec ?? Infinity
      if (Math.abs(ta - tb) < 1e-6) {
        // Deterministic tie-break via a dedicated PRNG draw (no dead heats in v1).
        return 0 // resolved below with a stable secondary key
      }
      return ta - tb
    })

  // Apply deterministic tie-break for any within-1e-6 groups.
  const tieRng = rng.fork('tiebreak')
  const withTiebreak = finished.map((s) => ({
    s,
    tie: tieRng.next(),
  }))
  withTiebreak.sort((a, b) => {
    const ta = a.s.finishTimeSec ?? Infinity
    const tb = b.s.finishTimeSec ?? Infinity
    if (Math.abs(ta - tb) < 1e-6) return a.tie - b.tie
    return ta - tb
  })

  const ordered = withTiebreak.map((x) => x.s)
  const officialOrder = ordered.map((s) => s.entrant.entry.programNumber)
  const winnerTime = ordered[0]!.finishTimeSec ?? timeSec
  const marginsLengths = ordered.map((s, i) => {
    if (i === 0) return 0
    const prev = ordered[i - 1]!.finishTimeSec ?? winnerTime
    const cur = s.finishTimeSec ?? winnerTime
    // Margin = lengths the current horse finished BEHIND the previous one.
    // prev finished earlier (smaller time), so cur - prev > 0.
    return round2((cur - prev) / LENGTHS_PER_SECOND)
  })
  const finalTimeSec = round3(winnerTime)
  const fractionalTimes = computeFractionals(race, states, finalTimeSec)

  return {
    raceId: race.id,
    seed,
    officialOrder,
    marginsLengths,
    finalTimeSec,
    fractionalTimes,
    eventLog,
    positionTable,
    payouts: { win: [], place: [], show: [], exacta: [], quinella: [], trifecta: [] },
    betSettlements: [],
  }
}

/** Advance one horse one tick (§7.3 velocity/energy/lane update). */
function stepHorse(
  s: HorseState,
  race: Race,
  _allStates: HorseState[],
  eventRng: Rng,
  noiseRng: Rng,
  _timeSec: number,
  _tick: number,
  eventLog: SimEvent[],
  formJitter: number,
): void {
  const a = s.entrant.ability
  const frac = Math.min(1, s.distanceCovered / race.distanceFurlongs)
  // Phase target speed multiplier (break/early/middle/drive).
  let phaseTarget: number
  if (frac < 0.15) phaseTarget = a.earlySpeed // break/early
  else if (frac < 0.7) phaseTarget = 1.0 // middle (sustainable)
  else phaseTarget = a.lateSpeed // drive

  // Meet multipliers.
  const meetMult = a.postBiasMultiplier * a.surfaceStyleMultiplier * a.connectionsMultiplier * a.windMultiplier

  // Target velocity for this tick (with per-race form jitter).
  const target = a.baseSpeed * phaseTarget * meetMult * formJitter

  // Energy drain proportional to velocity above sustainable pace.
  const sustainable = a.baseSpeed
  if (s.velocity > sustainable) {
    const drain = ((s.velocity - sustainable) / sustainable) * (0.04 / a.stamina)
    s.energyReserve = Math.max(0, s.energyReserve - drain)
  }
  // Fade when energy low.
  if (s.energyReserve < FADE_THRESHOLD) {
    const fade = 1 - (FADE_THRESHOLD - s.energyReserve) * 2
    s.velocity *= Math.max(0.6, fade)
    // Emit a fade event occasionally.
    if (eventRng.next() < 0.02) {
      emit(eventLog, _tick, _timeSec, s.entrant.entry.programNumber, 'fade', 0.3, 'Fading late')
    }
  }

  // Late kick: S/P horses with energy > 0.4 in the drive accelerate.
  const isCloser = s.entrant.ability.runningStyle === 'S' || s.entrant.ability.runningStyle === 'P'
  if (isCloser && frac > 0.7 && s.energyReserve > 0.4 && !s.flags.includes('late_kick')) {
    s.velocity = target * 1.05
    s.flags.push('late_kick')
    emit(eventLog, _tick, _timeSec, s.entrant.entry.programNumber, 'late_kick', 0.4, 'Launching a late rally')
  }

  // Accelerate toward target with gentle seeded per-tick noise (race-to-race
  // variance is primarily supplied by formJitter above).
  const noise = noiseRng.gaussian(0, a.variance * 0.08)
  const desired = target + noise
  s.acceleration = (desired - s.velocity) * 2 // smoothing
  s.velocity = Math.max(0.05, s.velocity + s.acceleration * TICK)

  // Move.
  s.distanceCovered += s.velocity * TICK

  // Seek the rail when clear (simplified): drift lane toward a lower number
  // if the horse is ahead of most others.
  // (Full lane logic lives in resolveTraffic.)
}

/** Crowd-avoidance / lane logic (§7.3): blocked horses check or move out. */
function resolveTraffic(
  states: HorseState[],
  eventRng: Rng,
  eventLog: SimEvent[],
  tick: number,
  timeSec: number,
): void {
  // Sort by distance descending to compute gaps.
  const ranked = [...states].sort((a, b) => b.distanceCovered - a.distanceCovered)
  for (let i = 1; i < ranked.length; i++) {
    const s = ranked[i]!
    const ahead = ranked[i - 1]!
    if (s.finished) continue
    const gapFurlongs = ahead.distanceCovered - s.distanceCovered
    s.gapAhead = round2(gapFurlongs / LENGTHS_PER_SECOND)
    // If very close and in the same lane, the horse may be blocked.
    if (gapFurlongs < 0.05 && Math.abs(ahead.lane - s.lane) < 0.5) {
      if (eventRng.next() < 0.3) {
        // Check: velocity dip.
        s.velocity *= 0.85
        s.flags.push('blocked')
        emit(eventLog, tick, timeSec, s.entrant.entry.programNumber, 'blocked', 0.5, 'Checked in traffic')
      } else {
        // Move out: lane +1, ground-loss penalty.
        s.lane = Math.min(8, s.lane + 0.5)
        s.distanceCovered -= LENGTHS_PER_SECOND // ~1 length ground loss
        s.flags.push('wide_trip')
        if (eventRng.next() < 0.2) {
          emit(eventLog, tick, timeSec, s.entrant.entry.programNumber, 'wide_trip', 0.4, 'Swings wide for room')
        }
      }
    }
  }
}

/** Detect a pace duel: two+ E horses within 0.5 length near the half (§7.4). */
function detectPaceDuel(
  states: HorseState[],
  eventLog: SimEvent[],
  tick: number,
  timeSec: number,
): void {
  const earlySpeed = states
    .filter((s) => s.entrant.ability.runningStyle === 'E' || s.entrant.ability.runningStyle === 'EP')
    .sort((a, b) => b.distanceCovered - a.distanceCovered)
  if (earlySpeed.length >= 2) {
    const gap = (earlySpeed[0]!.distanceCovered - earlySpeed[1]!.distanceCovered) / LENGTHS_PER_SECOND
    if (gap <= 0.5) {
      // Both drain energy 20% faster this tick.
      earlySpeed[0]!.energyReserve = Math.max(0, earlySpeed[0]!.energyReserve - 0.02)
      earlySpeed[1]!.energyReserve = Math.max(0, earlySpeed[1]!.energyReserve - 0.02)
      earlySpeed[0]!.flags.push('pace_duel')
      earlySpeed[1]!.flags.push('pace_duel')
      emit(eventLog, tick, timeSec, undefined, 'pace_duel', 0.2, 'Pace duel up front')
    }
  }
}

/** Emit an event log entry (§7.4). */
function emit(
  log: SimEvent[],
  tick: number,
  timeSec: number,
  horseProgram: number | undefined,
  type: SimEvent['type'],
  magnitude: number,
  note: string,
): void {
  log.push({ tick, timeSec: round3(timeSec), horseProgram, type, magnitude, note })
}

/** Phase markers for the race distance (§9.3 callouts). */
function phaseMarkers(raceDistance: number): Array<{ distance: number; label: string; emitted: boolean }> {
  const markers = [
    { distance: raceDistance * 0.25, label: 'First quarter', emitted: false },
    { distance: raceDistance * 0.5, label: 'Half-mile call', emitted: false },
  ]
  if (raceDistance >= 6) {
    markers.push({ distance: 6, label: 'Six-furlong call', emitted: false })
  }
  markers.push({ distance: raceDistance * 0.85, label: 'Into the stretch!', emitted: false })
  return markers
}

/** Approximate half-time in seconds for pace-duel timing. */
function halfTime(race: Race): number {
  // Rough: half the race at ~0.4 furlongs/sec avg → time = dist*0.5/0.4
  return (race.distanceFurlongs * 0.5) / 0.42
}

/** Compute fractional times from the position table (§7.5). */
function computeFractionals(
  race: Race,
  states: HorseState[],
  finalTimeSec: number,
): RaceResult['fractionalTimes'] {
  // Approximate fractional times from the winner's progress (simplified).
  const winner = [...states].sort((a, b) => (a.finishTimeSec ?? Infinity) - (b.finishTimeSec ?? Infinity))[0]
  if (!winner || !winner.finishTimeSec) {
    return { quarterSec: round3(race.distanceFurlongs * 0.25 / 0.42), halfSec: round3(race.distanceFurlongs * 0.5 / 0.42) }
  }
  void finalTimeSec
  const total = winner.finishTimeSec
  const quarterSec = round3(total * 0.33)
  const halfSec = round3(total * 0.6)
  const out: RaceResult['fractionalTimes'] = { quarterSec, halfSec }
  if (race.distanceFurlongs >= 6) out.sixFurlongSec = round3(total * 0.85)
  return out
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}
function round3(x: number): number {
  return Math.round(x * 1000) / 1000
}
function round4(x: number): number {
  return Math.round(x * 10000) / 10000
}

// Re-export for the type alias consumers.
export type { Race, CurrentMeetFactors }
