/**
 * TRS pure math helpers (PRD §6.6, §6.2, §8).
 *
 * Every function here is side-effect free and deterministic: no RNG, no I/O.
 * These are the building blocks for the handicapping blend, Harville
 * place/show/finish distributions, and odds/length formatting.
 */

// ── clamping ───────────────────────────────────────────────────────────────
/** Clamp x to [min, max]. */
export function clamp(x: number, min: number, max: number): number {
  if (x < min) return min
  if (x > max) return max
  return x
}

/** Clamp x to [0, 1]. */
export function clamp01(x: number): number {
  return clamp(x, 0, 1)
}

// ── normalization ──────────────────────────────────────────────────────────
/** Scale values so they sum to `target` (default 1). Empty → []. */
export function normalizeToSum(values: number[], target = 1): number[] {
  const total = values.reduce((a, x) => a + x, 0)
  if (total === 0) return values.map(() => 0)
  const k = target / total
  return values.map((x) => x * k)
}

/**
 * Map values into [outMin, outMax] via min-max scaling (PRD §6.2 "normalized
 * against the field"). Constant array → all outMax (no signal to differentiate).
 */
export function minMaxNormalize(
  values: number[],
  outMin = 0,
  outMax = 100,
): number[] {
  if (values.length === 0) return []
  let lo = Infinity
  let hi = -Infinity
  for (const v of values) {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (hi === lo) return values.map(() => outMax)
  const span = hi - lo
  return values.map((v) => outMin + ((v - lo) / span) * (outMax - outMin))
}

/** Standard-score normalize: (x - mean)/std. Zero-variance array → all 0. */
export function zScoreNormalize(values: number[]): number[] {
  if (values.length === 0) return []
  const mean = values.reduce((a, x) => a + x, 0) / values.length
  const variance =
    values.reduce((a, x) => a + (x - mean) * (x - mean), 0) / values.length
  const std = Math.sqrt(variance)
  if (std === 0) return values.map(() => 0)
  return values.map((x) => (x - mean) / std)
}

// ── softmax ────────────────────────────────────────────────────────────────
/**
 * Numerically stable softmax. Subtract the max logit before exp to avoid
 * overflow. Output sums to 1.
 */
export function softmax(logits: number[]): number[] {
  if (logits.length === 0) return []
  const max = Math.max(...logits)
  const exps = logits.map((x) => Math.exp(x - max))
  const total = exps.reduce((a, x) => a + x, 0)
  return exps.map((e) => e / total)
}

/**
 * Softmax over values/scale (PRD §6.6: win prob = softmax(R_i / 12)).
 * Equivalent to softmax(values.map(v => v/scale)).
 */
export function softmaxScaled(values: number[], scale: number): number[] {
  if (scale === 0) throw new Error('softmaxScaled: scale must be non-zero')
  return softmax(values.map((v) => v / scale))
}

// ── Harville method (PRD §6.6, AT-5) ───────────────────────────────────────
/**
 * Exact-enumeration Harville top-3 finish distribution (PRD §6.6).
 *
 * For each horse i:
 *  - P(1st=i) = p_i
 *  - P(2nd=i) = Σ_{j≠i} p_j · p_i / (1 - p_j)
 *  - P(3rd=i) = Σ_{j≠i,k≠i,k≠j} p_j · p_k/(1-p_j) · p_i / (1 - p_j - p_k)
 *
 * Each returned array sums to 1. n ≤ 8 keeps the O(n³) triple loop trivial.
 * Guards against div-by-zero when a pWin is 0 or 1.
 */
export function harvilleTop3(pWin: number[]): {
  pFirst: number[]
  pSecond: number[]
  pThird: number[]
} {
  const n = pWin.length
  const pFirst = new Array<number>(n).fill(0)
  const pSecond = new Array<number>(n).fill(0)
  const pThird = new Array<number>(n).fill(0)

  for (let i = 0; i < n; i++) {
    pFirst[i] = pWin[i]!
  }

  for (let j = 0; j < n; j++) {
    const denom2 = 1 - pWin[j]!
    if (denom2 <= 0) continue // j wins with prob 1 → nobody is 2nd-from-j path
    for (let i = 0; i < n; i++) {
      if (i === j) continue
      pSecond[i]! += (pWin[j]! * pWin[i]!) / denom2
    }
  }

  for (let j = 0; j < n; j++) {
    const denom2 = 1 - pWin[j]!
    if (denom2 <= 0) continue
    for (let k = 0; k < n; k++) {
      if (k === j) continue
      const denom3 = denom2 - pWin[k]!
      if (denom3 <= 0) continue
      for (let i = 0; i < n; i++) {
        if (i === j || i === k) continue
        // P(1st=j, 2nd=k, 3rd=i) = p_j · p_k/(1-p_j) · p_i/(1-p_j-p_k)
        pThird[i]! += (pWin[j]! * pWin[k]!) / denom2 / denom3 * pWin[i]!
      }
    }
  }

  return { pFirst, pSecond, pThird }
}

/**
 * Harville exacta: P(a 1st AND b 2nd) = pWin_a · pWin_b / (1 - pWin_a) (PRD §8).
 * Returns 0 if a===b. Guards div-by-zero.
 */
export function harvilleExacta(pWin: number[], a: number, b: number): number {
  if (a === b) return 0
  const pa = pWin[a]!
  const denom = 1 - pa
  if (denom <= 0) return 0
  return (pa * pWin[b]!) / denom
}

/**
 * Harville trifecta: P(a,b,c in exact order) (PRD §8).
 * = pWin_a · pWin_b/(1-pWin_a) · pWin_c/(1-pWin_a-pWin_b).
 */
export function harvilleTrifecta(
  pWin: number[],
  a: number,
  b: number,
  c: number,
): number {
  if (a === b || b === c || a === c) return 0
  const pa = pWin[a]!
  const denom2 = 1 - pa
  if (denom2 <= 0) return 0
  const denom3 = denom2 - pWin[b]!
  if (denom3 <= 0) return 0
  return (pa * pWin[b]!) / denom2 / denom3 * pWin[c]!
}

// ── odds formatting ────────────────────────────────────────────────────────
/**
 * Standard US fractional odds increments, low → high. Used for nearest-match
 * display and pool boards (PRD §8.4, FR-6.3).
 */
export const STANDARD_FRACTION_ODDS = [
  '1-9', '1-5', '2-5', '1-2', '3-5', '4-5', '1-1', '6-5', '7-5', '3-2',
  '8-5', '9-5', '2-1', '5-2', '3-1', '7-2', '4-1', '9-2', '5-1', '6-1',
  '8-1', '10-1', '15-1', '20-1', '30-1', '50-1',
] as const

/** Convert a fractional odds string ('5-2') to decimal-to-1 (2.5). */
export function fractionToDecimalOdds(fraction: string): number {
  const m = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(fraction.trim())
  if (!m) throw new Error(`invalid fraction odds: ${fraction}`)
  const numerator = Number(m[1])
  const denominator = Number(m[2])
  if (denominator === 0) throw new Error(`zero denominator in odds: ${fraction}`)
  return numerator / denominator
}

/**
 * Snap a decimal-to-1 odds value to the nearest standard fraction (PRD §6.6
 * "nearest standard fraction"). E.g. 2.5 → '5-2', 3.4 → '3-1'.
 */
export function decimalToFractionOdds(decimal: number): string {
  let best: string = STANDARD_FRACTION_ODDS[0]
  let bestDelta = Infinity
  for (const frac of STANDARD_FRACTION_ODDS) {
    const f = fractionToDecimalOdds(frac)
    const delta = Math.abs(f - decimal)
    if (delta < bestDelta) {
      bestDelta = delta
      best = frac
    }
  }
  return best
}

// ── lengths ↔ seconds (PRD §7.5, par_tables constants) ────────────────────
/** 1 length ≈ 0.17 s at finishing velocity (PRD §7.5). */
export function lengthsToSeconds(
  lengths: number,
  lengthsPerSecond = 0.17,
): number {
  return lengths * lengthsPerSecond
}

/** Inverse of lengthsToSeconds. */
export function secondsToLengths(
  seconds: number,
  lengthsPerSecond = 0.17,
): number {
  if (lengthsPerSecond === 0) return 0
  return seconds / lengthsPerSecond
}
