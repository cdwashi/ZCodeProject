// Toolchain smoke test — confirms Vitest + jsdom + Canvas stub wiring is sound.
// Deleted once real suites exist; kept during PHASE 0 to validate the scaffold.
import { describe, it, expect } from 'vitest'

describe('scaffold smoke test', () => {
  it('runs arithmetic under vitest', () => {
    expect(1 + 1).toBe(2)
  })

  it('has a stubbed canvas 2d context under jsdom', () => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    expect(ctx).not.toBeNull()
    // The setup stub makes fillRect a no-op rather than throwing.
    expect(() => ctx!.fillRect(0, 0, 10, 10)).not.toThrow()
  })

  it('respects determinism convention: same seed reproduces a value', () => {
    // Sanity for the PRNG contract we'll freeze next.
    const make = (seed: number) => {
      let s = seed >>> 0
      return () => {
        s |= 0
        s = (s + 0x6d2b79f5) | 0
        let t = Math.imul(s ^ (s >>> 15), 1 | s)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
    }
    const a = make(0x12345678)()
    const b = make(0x12345678)()
    expect(a).toBe(b)
  })
})
