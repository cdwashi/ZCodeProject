import { describe, it, expect } from 'vitest'
import { createRng, generateSeed } from './rng'

describe('createRng — determinism (PRD §7.1, AT-7)', () => {
  it('reproduces an identical draw sequence for the same seed', () => {
    const a = createRng('deadbeef')
    const b = createRng('deadbeef')
    const seqA: number[] = []
    for (let i = 0; i < 1000; i++) seqA.push(a.next())
    const seqB = Array.from({ length: 1000 }, () => b.next())
    expect(seqA).toEqual(seqB)
  })

  it('produces floats strictly in [0, 1)', () => {
    const rng = createRng('abc123')
    for (let i = 0; i < 10000; i++) {
      const v = rng.next()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('int(min, max) always lands within [min, max] inclusive', () => {
    const rng = createRng('777')
    for (let i = 0; i < 10000; i++) {
      const v = rng.int(1, 6)
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(6)
      expect(Number.isInteger(v)).toBe(true)
    }
  })
})

describe('createRng — fork', () => {
  it('does not advance the parent state', () => {
    const parent = createRng('parent')
    parent.int(0, 100) // advance a bit
    const stateBeforeFork = parent.state
    const child = parent.fork('sub')
    // Draw a lot from the child.
    for (let i = 0; i < 100; i++) child.next()
    // Parent state must be unchanged by forking + child draws.
    expect(parent.state).toBe(stateBeforeFork)
  })

  it('produces a deterministic child for the same parent state + label', () => {
    const p1 = createRng('seed1')
    p1.next()
    const c1 = p1.fork('market')
    const seq1 = Array.from({ length: 50 }, () => c1.next())

    const p2 = createRng('seed1')
    p2.next() // same advance → same state
    const c2 = p2.fork('market')
    const seq2 = Array.from({ length: 50 }, () => c2.next())

    expect(seq1).toEqual(seq2)
  })

  it('different labels produce different streams', () => {
    const parent = createRng('xyz')
    const a = Array.from({ length: 20 }, () => parent.fork('A').next())
    const b = Array.from({ length: 20 }, () => createRng('xyz').fork('B').next())
    expect(a).not.toEqual(b)
  })
})

describe('createRng — gaussian (Box–Muller)', () => {
  it('mean ≈ 0, std ≈ 1 over 100k draws', () => {
    const rng = createRng('normal-test')
    const n = 100000
    let sum = 0
    const draws: number[] = []
    for (let i = 0; i < n; i++) {
      const v = rng.gaussian()
      sum += v
      draws.push(v)
    }
    const mean = sum / n
    const variance = draws.reduce((a, x) => a + (x - mean) * (x - mean), 0) / n
    const std = Math.sqrt(variance)
    expect(mean).toBeCloseTo(0, 1) // ±0.05 tolerance
    expect(std).toBeGreaterThan(0.95)
    expect(std).toBeLessThan(1.05)
  })

  it('respects mean/sigma shifts', () => {
    const rng = createRng('shift')
    let sum = 0
    const n = 50000
    for (let i = 0; i < n; i++) sum += rng.gaussian(10, 5)
    const mean = sum / n
    expect(mean).toBeGreaterThan(9.7)
    expect(mean).toBeLessThan(10.3)
  })
})

describe('createRng — distribution sanity', () => {
  it('100k draws fill all 10 buckets with no empties', () => {
    const rng = createRng('hist')
    const buckets = new Array<number>(10).fill(0)
    for (let i = 0; i < 100000; i++) {
      const b = Math.min(9, Math.floor(rng.next() * 10))
      buckets[b]!++
    }
    // No empty bucket; each should be within ±15% of expected (10000).
    for (const count of buckets) {
      expect(count).toBeGreaterThan(8500)
      expect(count).toBeLessThan(11500)
    }
  })
})

describe('pick', () => {
  it('returns a member of the array', () => {
    const rng = createRng('pick')
    const items = ['a', 'b', 'c', 'd']
    for (let i = 0; i < 100; i++) {
      expect(items).toContain(rng.pick(items))
    }
  })

  it('throws on empty array', () => {
    const rng = createRng('pick-empty')
    expect(() => rng.pick([])).toThrow()
  })
})

describe('generateSeed', () => {
  it('returns an 8-char lowercase hex string', () => {
    for (let i = 0; i < 50; i++) {
      expect(generateSeed()).toMatch(/^[0-9a-f]{8}$/)
    }
  })
})
