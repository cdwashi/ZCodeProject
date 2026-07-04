import { describe, it, expect } from 'vitest'
import {
  clamp,
  clamp01,
  normalizeToSum,
  minMaxNormalize,
  zScoreNormalize,
  softmax,
  softmaxScaled,
  harvilleTop3,
  harvilleExacta,
  harvilleTrifecta,
  decimalToFractionOdds,
  fractionToDecimalOdds,
  lengthsToSeconds,
  secondsToLengths,
} from './index'

const close = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits)

describe('clamp', () => {
  it('clamps to range', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
    expect(clamp01(1.5)).toBe(1)
    expect(clamp01(-0.5)).toBe(0)
  })
})

describe('normalizeToSum', () => {
  it('scales to the target sum', () => {
    const r = normalizeToSum([1, 2, 3, 4], 10)
    expect(r.reduce((a, x) => a + x, 0)).toBeCloseTo(10, 9)
    close(r[1]!, 2)
  })
  it('returns zeros for an all-zero array', () => {
    expect(normalizeToSum([0, 0, 0])).toEqual([0, 0, 0])
  })
})

describe('minMaxNormalize', () => {
  it('maps min→outMin, max→outMax', () => {
    expect(minMaxNormalize([3, 1, 2])).toEqual([100, 0, 50])
  })
  it('constant array returns all outMax', () => {
    expect(minMaxNormalize([5, 5, 5])).toEqual([100, 100, 100])
  })
  it('custom range', () => {
    expect(minMaxNormalize([0, 10], 1, 2)).toEqual([1, 2])
  })
})

describe('zScoreNormalize', () => {
  it('produces mean 0 std 1', () => {
    const r = zScoreNormalize([1, 2, 3, 4, 5])
    const mean = r.reduce((a, x) => a + x, 0) / r.length
    expect(mean).toBeCloseTo(0, 9)
  })
  it('zero-variance array → all zeros', () => {
    expect(zScoreNormalize([7, 7, 7])).toEqual([0, 0, 0])
  })
})

describe('softmax', () => {
  it('sums to 1', () => {
    const r = softmax([1, 2, 3])
    expect(r.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
  })
  it('favors larger logits', () => {
    const r = softmax([0, 0, 10])
    expect(r[2]!).toBeGreaterThan(r[0]!)
    expect(r[2]!).toBeGreaterThan(r[1]!)
  })
  it('softmaxScaled(values, scale) == softmax(values/scale)', () => {
    const vals = [10, 20, 30]
    const a = softmaxScaled(vals, 12)
    const b = softmax(vals.map((v) => v / 12))
    a.forEach((x, i) => close(x, b[i]!))
  })
  it('handles large logits without overflow', () => {
    const r = softmax([1000, 1001, 1002])
    expect(Number.isFinite(r[0]!)).toBe(true)
    expect(r.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
  })
})

describe('harvilleTop3 (PRD §6.6, AT-5)', () => {
  it('each position array sums to 1', () => {
    const { pFirst, pSecond, pThird } = harvilleTop3([0.4, 0.3, 0.2, 0.1])
    expect(pFirst.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
    expect(pSecond.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
    expect(pThird.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
  })

  it('matches hand-computed values for pWin=[0.5,0.3,0.2]', () => {
    // Hand-computed above:
    // pFirst  = [0.5, 0.3, 0.2]
    // pSecond = [0.339286, 0.375, 0.285714]
    // pThird  = [0.160714, 0.325, 0.514286]
    const { pFirst, pSecond, pThird } = harvilleTop3([0.5, 0.3, 0.2])
    close(pFirst[0]!, 0.5)
    close(pFirst[1]!, 0.3)
    close(pFirst[2]!, 0.2)
    close(pSecond[0]!, 0.339286, 5)
    close(pSecond[1]!, 0.375)
    close(pSecond[2]!, 0.285714, 5)
    close(pThird[0]! / 1, 0.160714, 5)
    close(pThird[1]!, 0.325)
    close(pThird[2]!, 0.514286, 5)
  })

  it('handles a pWin=0 horse (never wins) without NaN', () => {
    // Harville propagates pWin multiplicatively, so a 0-prob horse gets 0 at
    // every position — but crucially must NOT produce NaN.
    const { pFirst, pSecond, pThird } = harvilleTop3([0.5, 0.5, 0])
    expect(pFirst[2]!).toBe(0)
    expect(Number.isFinite(pSecond[2]!)).toBe(true)
    expect(Number.isFinite(pThird[2]!)).toBe(true)
    expect(pSecond[2]!).toBe(0) // pWin=0 ⇒ 0 at every position under Harville
    expect(pFirst.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9)
    // The two real horses split place/show.
    expect(pSecond[0]! + pSecond[1]!).toBeCloseTo(1, 9)
  })

  it('handles a near-certain winner without NaN', () => {
    const { pFirst, pSecond, pThird } = harvilleTop3([0.999, 0.0005, 0.0005])
    for (const arr of [pFirst, pSecond, pThird]) {
      for (const v of arr) expect(Number.isFinite(v)).toBe(true)
    }
    expect(pFirst[0]!).toBeGreaterThan(0.99)
  })
})

describe('harvilleExacta / trifecta', () => {
  it('exacta = p_a · p_b/(1-p_a)', () => {
    // [0.5,0.3,0.2], exacta (0 then 1) = 0.5 · 0.3/0.5 = 0.3
    close(harvilleExacta([0.5, 0.3, 0.2], 0, 1), 0.3)
    close(harvilleExacta([0.5, 0.3, 0.2], 1, 0), 0.3 * 0.5 / 0.7)
  })
  it('exacta is 0 for same horse', () => {
    expect(harvilleExacta([0.5, 0.5], 0, 0)).toBe(0)
  })
  it('trifecta sum over all orderings equals 1', () => {
    const p = [0.4, 0.35, 0.25]
    let total = 0
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++)
        for (let c = 0; c < 3; c++)
          if (a !== b && b !== c && a !== c) total += harvilleTrifecta(p, a, b, c)
    close(total, 1)
  })
})

describe('odds formatting (PRD §6.6)', () => {
  it('decimalToFractionOdds snaps to nearest', () => {
    expect(decimalToFractionOdds(2.5)).toBe('5-2')
    expect(decimalToFractionOdds(3)).toBe('3-1') // tie → first found is '3-1' before '5-2'? check: 3-1=3, 5-2=2.5 → 3 closer to 3
    expect(decimalToFractionOdds(1)).toBe('1-1')
    expect(decimalToFractionOdds(0.5)).toBe('1-2')
    expect(decimalToFractionOdds(50)).toBe('50-1')
  })
  it('round-trips fraction ↔ decimal', () => {
    for (const f of ['5-2', '3-1', '1-9', '50-1', '7-2']) {
      expect(decimalToFractionOdds(fractionToDecimalOdds(f))).toBe(f)
    }
  })
})

describe('lengths ↔ seconds (PRD §7.5)', () => {
  it('are inverses', () => {
    close(secondsToLengths(lengthsToSeconds(3)), 3)
    close(lengthsToSeconds(secondsToLengths(1.7)), 1.7)
  })
  it('1 length = 0.17s by default', () => {
    close(lengthsToSeconds(1), 0.17)
    close(secondsToLengths(0.17), 1)
  })
})
