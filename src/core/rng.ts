/**
 * TRS seeded PRNG — the determinism spine (PRD §7.1, NFR-1, AT-7, AT-15).
 *
 * A single 32-bit seed drives a mulberry32 generator. Given identical inputs
 * and seed, every downstream draw (simulation events, pool noise, AI horse
 * generation) reproduces bit-identically across sessions and machines.
 *
 * Design notes:
 *  - All arithmetic is uint32 via `>>> 0`; no floats leak into state.
 *  - `fork(label)` produces an independent child whose future draws do not
 *    advance the parent — critical for keeping sub-systems (market noise vs
 *    race events) reproducible without coupling their draw order.
 *  - `generateSeed()` uses the Web Crypto API when present, else Math.random.
 */

import type { CreateRng, GenerateSeed, Rng } from '@/contracts'

/** FNV-1a-ish 32-bit string hash (deterministic, no native deps). */
function hashString32(str: string): number {
  let h = 0x811c9dc5 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  // avalanche
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

/**
 * Parse a hex seed string into a uint32. Accepts any hex length; pads/truncates
 * to 32 bits deterministically. Never throws on reasonable input.
 */
function parseSeed(seed: string): number {
  if (!seed || typeof seed !== 'string') return 0x9e3779b9 >>> 0
  const hex = /^[0-9a-fA-F]+$/.test(seed.trim()) ? seed.trim() : null
  if (hex === null) {
    // Non-hex string: hash it so any user-typed seed is usable.
    return hashString32(seed)
  }
  // Fold hex into 32 bits via xor of 8-char windows so length doesn't matter.
  let acc = 0
  for (let i = 0; i < hex.length; i += 8) {
    const chunk = hex.slice(i, i + 8).padEnd(8, '0')
    acc ^= parseInt(chunk, 16) >>> 0
  }
  return acc >>> 0
}

/** Mulberry32 step: advances state, returns float in [0, 1). */
function mulberry32Step(state: { s: number }): number {
  state.s = (state.s + 0x6d2b79f5) >>> 0
  let t = state.s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Construct an Rng from a 32-bit hex seed string (PRD §7.1). */
export const createRng: CreateRng = (seed: string): Rng => {
  const state = { s: parseSeed(seed) >>> 0 }
  // Box–Muller spare-gaussian cache.
  let spare: number | null = null

  const self: Rng = {
    next(): number {
      return mulberry32Step(state)
    },
    int(min: number, max: number): number {
      if (max < min) [min, max] = [max, min] // tolerate reversed bounds
      const span = max - min + 1
      // Use integer-mapped rejection-free floor for uniformity.
      return min + Math.floor(mulberry32Step(state) * span)
    },
    gaussian(mean = 0, sigma = 1): number {
      if (spare !== null) {
        const v = spare
        spare = null
        return mean + sigma * v
      }
      // Box–Muller: two uniform draws → two independent normals.
      let u = 0
      let v = 0
      let s = 0
      do {
        u = mulberry32Step(state) * 2 - 1
        v = mulberry32Step(state) * 2 - 1
        s = u * u + v * v
      } while (s === 0 || s >= 1)
      const mul = Math.sqrt((-2 * Math.log(s)) / s)
      spare = v * mul
      return mean + sigma * (u * mul)
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new Error('pick() called on empty array')
      return items[Math.floor(mulberry32Step(state) * items.length)]!
    },
    fork(label: string): Rng {
      // Mix current parent state + label hash → child seed. Parent NOT advanced.
      const childSeed = (Math.imul(state.s, 0x9e3779b1) ^ hashString32(label)) >>> 0
      const childHex = childSeed.toString(16).padStart(8, '0')
      return createRng(childHex)
    },
    get state(): number {
      return state.s >>> 0
    },
  }
  return self
}

/** Generate a fresh 32-bit hex seed (PRD §7.1). Uses crypto when available. */
export const generateSeed: GenerateSeed = (): string => {
  const crypto = globalThis.crypto as Crypto | undefined
  if (crypto && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return (buf[0]! >>> 0).toString(16).padStart(8, '0')
  }
  // Fallback: must NOT be used in determinism-sensitive paths.
  return (Math.floor(Math.random() * 0x100000000) >>> 0)
    .toString(16)
    .padStart(8, '0')
}
