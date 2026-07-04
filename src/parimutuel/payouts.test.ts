/**
 * Parimutuel tests (PRD §8; acceptance AT-9, AT-10, E9, E10).
 *
 * Covers:
 *  - AT-9: the §8.3 worked example (Win $40k pool, 17% takeout, $9500 on
 *    winner → $6.80 per $2) plus a suite for all six pools, takeout bounds,
 *    breakage rounding, and the $2.20 minimum.
 *  - AT-10: Exacta/Trifecta payouts match the exact finish order; Quinella the
 *    unordered top pair.
 *  - E9: winning combination with no crowd money → synthetic $2 ticket + log.
 *  - E10: payout below minimum → $2.20 + "minus pool (synthetic)" note.
 *  - Determinism: same seed → identical pools.
 */

import { describe, it, expect } from 'vitest'
import { v4 as uuid } from 'uuid'
import { generatePools, settlePayouts, betCombinations, takeoutFor } from './index'
import type {
  Bet,
  FrozenPool,
  GeneratePoolsInput,
  PoolSettings,
} from '@/contracts'
import type { PoolType } from '@/contracts/enums'
import { poolSettingsSchema } from '@/contracts/schemas'

const UUID = () => uuid()
const defaultSettings = (): PoolSettings => poolSettingsSchema.parse({})

/** A simple pWin distribution over a 6-horse field. */
const pWin6: Record<number, number> = {
  1: 0.40, 2: 0.25, 3: 0.15, 4: 0.10, 5: 0.07, 6: 0.03,
}
const field6 = [1, 2, 3, 4, 5, 6]

function genPools(opts?: Partial<GeneratePoolsInput>) {
  return generatePools({
    pWin: pWin6,
    settings: defaultSettings(),
    fieldPrograms: field6,
    marketSeed: 'aabbccdd',
    snapshotCount: 6,
    ...opts,
  })
}

describe('generatePools — determinism & structure (§8.2)', () => {
  it('same market seed → identical frozen pools', () => {
    const a = genPools()
    const b = genPools()
    expect(JSON.stringify(a.frozen)).toBe(JSON.stringify(b.frozen))
  })

  it('different seed → different money distribution', () => {
    const a = genPools({ marketSeed: 'aabbccdd' })
    const b = genPools({ marketSeed: '11223344' })
    expect(JSON.stringify(a.frozen)).not.toEqual(JSON.stringify(b.frozen))
  })

  it('produces K snapshots growing 20%→100%', () => {
    const out = genPools({ snapshotCount: 6 })
    expect(out.snapshots).toHaveLength(6)
    expect(out.snapshots[0]!.fraction).toBeLessThan(out.snapshots[5]!.fraction)
    expect(out.snapshots[5]!.fraction).toBeCloseTo(1.0, 5)
  })

  it('each pool has combinations covering the field', () => {
    const out = genPools()
    // Win pool: one combo per horse.
    expect(out.frozen.win.combinations).toHaveLength(6)
    // Exacta: 6×5 ordered pairs.
    expect(out.frozen.exacta.combinations).toHaveLength(30)
    // Quinella: C(6,2)=15 unordered pairs.
    expect(out.frozen.quinella.combinations).toHaveLength(15)
    // Trifecta: 6×5×4 ordered triples.
    expect(out.frozen.trifecta.combinations).toHaveLength(120)
  })

  it('crowd money favors the favorite (longshot bias γ=0.92)', () => {
    const out = genPools()
    const favMoney = moneyOn(out.frozen.win, [1])
    const longMoney = moneyOn(out.frozen.win, [6])
    expect(favMoney).toBeGreaterThan(longMoney)
  })

  it('net pool = gross × (1 − takeout)', () => {
    const out = genPools()
    for (const type of ['win', 'place', 'show', 'exacta', 'quinella', 'trifecta'] as PoolType[]) {
      const pool = out.frozen[type]
      const t = takeoutFor(type, defaultSettings())
      expect(pool.netPool).toBeCloseTo(pool.grossPool * (1 - t), 1)
    }
  })
})

describe('settlePayouts — AT-9 worked example (§8.3)', () => {
  it('Win: $40k pool, 17% takeout, $9500 on winner → $6.80 per $2', () => {
    // Build a win pool matching the worked example exactly.
    const settings = defaultSettings()
    const grossPool = 40000
    const netPool = grossPool * (1 - settings.takeout.winPlaceShow) // 33200
    const winnerMoney = 9500
    const winPool: FrozenPool = {
      type: 'win',
      grossPool,
      netPool,
      combinations: field6.map((p) => ({
        combination: [p],
        money: p === 1 ? winnerMoney : (grossPool - winnerMoney) / 5,
      })),
    }
    const frozen = emptyPools(settings)
    frozen.win = winPool

    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [1, 2, 3, 4, 5, 6],
      userBets: [],
    })
    const winPayout = result.payouts.win[0]!
    // raw = 2 × 33200 / 9500 = 6.989 → breakage → 6.80
    expect(winPayout.payoutPer2).toBe(6.8)
    expect(winPayout.combination).toEqual([1])
  })
})

describe('settlePayouts — all six pools (§8.3, AT-10)', () => {
  const result = settlePayouts({
    frozen: genPools().frozen,
    settings: defaultSettings(),
    officialOrder: [1, 2, 3, 4, 5, 6],
    userBets: [],
  })

  it('Win/Place/Show each produce payouts for the top finishers', () => {
    expect(result.payouts.win).toHaveLength(1)
    expect(result.payouts.place).toHaveLength(2)
    expect(result.payouts.show).toHaveLength(3)
  })

  it('Exacta/Trifecta payouts match the exact finish order', () => {
    expect(result.payouts.exacta[0]!.combination).toEqual([1, 2])
    expect(result.payouts.trifecta[0]!.combination).toEqual([1, 2, 3])
  })

  it('Quinella payout is the unordered top pair (sorted)', () => {
    expect([...result.payouts.quinella[0]!.combination].sort((a, b) => a - b)).toEqual([1, 2])
  })

  it('every payout ≥ $2.20 minimum', () => {
    for (const pool of Object.values(result.payouts)) {
      for (const entry of pool) {
        expect(entry.payoutPer2).toBeGreaterThanOrEqual(2.2)
      }
    }
  })

  it('breakage: every payout is a multiple of $0.20', () => {
    for (const pool of Object.values(result.payouts)) {
      for (const entry of pool) {
        // Round to cents first to defeat floating-point modulo artifacts,
        // then assert it's a whole multiple of $0.20 (= 20 cents).
        const cents = Math.round(entry.payoutPer2 * 100)
        expect(cents % 20).toBe(0)
      }
    }
  })
})

describe('settlePayouts — edge cases E9, E10', () => {
  it('E9: winning combo with no crowd money gets a synthetic $2 + adjustment log', () => {
    const settings = defaultSettings()
    // Exacta pool where the winning combo [3,1] has $0.
    const exactaPool: FrozenPool = {
      type: 'exacta',
      grossPool: 10000,
      netPool: 10000 * (1 - settings.takeout.exacta),
      combinations: [
        { combination: [1, 2], money: 4000 },
        { combination: [2, 1], money: 3000 },
        { combination: [1, 3], money: 3000 },
        // [3,1] absent → $0
      ],
    }
    const frozen = emptyPools(settings)
    frozen.exacta = exactaPool
    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [3, 1, 2, 4, 5, 6],
      userBets: [],
    })
    expect(result.adjustments.some((a) => /Exacta/.test(a) && /synthetic/.test(a))).toBe(true)
    // With $2 on [3,1], payout = 2 × net / 2 = net (huge, but valid).
    expect(result.payouts.exacta[0]!.combination).toEqual([3, 1])
  })

  it('E10: payout below $2.20 floor → $2.20 + "minus pool" note', () => {
    const settings = defaultSettings()
    // Win pool where the winner holds almost all the money → tiny payout.
    const winPool: FrozenPool = {
      type: 'win',
      grossPool: 10000,
      netPool: 10000 * (1 - settings.takeout.winPlaceShow),
      combinations: [
        { combination: [1], money: 30000 }, // heavily bet favorite
        { combination: [2], money: 1 },
        { combination: [3], money: 1 },
        { combination: [4], money: 1 },
        { combination: [5], money: 1 },
        { combination: [6], money: 1 },
      ],
    }
    const frozen = emptyPools(settings)
    frozen.win = winPool
    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [1, 2, 3, 4, 5, 6],
      userBets: [],
    })
    expect(result.payouts.win[0]!.payoutPer2).toBe(2.2)
    expect(result.payouts.win[0]!.note).toMatch(/minus pool/i)
  })
})

describe('settlePayouts — user bet settlement (§8.4)', () => {
  it('a winning Win bet returns stake × payout/2', () => {
    const settings = defaultSettings()
    const frozen = genPools().frozen
    const bet: Bet = {
      id: UUID(),
      type: 'win',
      selections: [1],
      costPer2: 2,
      combinations: 1,
      totalCost: 2,
    }
    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [1, 2, 3, 4, 5, 6],
      userBets: [bet],
    })
    const settle = result.settlements[0]!
    expect(settle.result).toBe('win')
    expect(settle.returnAmount).toBeCloseTo(result.payouts.win[0]!.payoutPer2, 2)
    expect(settle.net).toBeCloseTo(settle.returnAmount - 2, 2)
  })

  it('a losing bet has zero return', () => {
    const settings = defaultSettings()
    const frozen = genPools().frozen
    const bet: Bet = {
      id: UUID(),
      type: 'win',
      selections: [6],
      costPer2: 2,
      combinations: 1,
      totalCost: 2,
    }
    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [1, 2, 3, 4, 5, 6],
      userBets: [bet],
    })
    expect(result.settlements[0]!.result).toBe('lose')
    expect(result.settlements[0]!.returnAmount).toBe(0)
  })

  it('a winning Exacta box (2 selections → 2 combos) settles the right leg', () => {
    const settings = defaultSettings()
    const frozen = genPools().frozen
    const bet: Bet = {
      id: UUID(),
      type: 'exacta_box',
      selections: [1, 2], // covers [1,2] and [2,1]
      costPer2: 2,
      combinations: 2,
      totalCost: 4,
    }
    const result = settlePayouts({
      frozen,
      settings,
      officialOrder: [1, 2, 3, 4, 5, 6],
      userBets: [bet],
    })
    expect(result.settlements[0]!.result).toBe('win')
    // $4 staked, won the [1,2] leg once.
    expect(result.settlements[0]!.returnAmount).toBeCloseTo(
      result.payouts.exacta[0]!.payoutPer2,
      2,
    )
  })
})

describe('betCombinations (§8.1)', () => {
  it('expands exacta box into ordered pairs', () => {
    const bet: Bet = { id: UUID(), type: 'exacta_box', selections: [1, 2, 3], costPer2: 2, combinations: 6, totalCost: 12 }
    const combos = betCombinations(bet)
    expect(combos).toHaveLength(6) // 3×2
  })
  it('expands trifecta key (1 key + 2 others)', () => {
    const bet: Bet = { id: UUID(), type: 'trifecta_key', selections: [1, 2, 3], costPer2: 2, combinations: 2, totalCost: 4 }
    const combos = betCombinations(bet)
    expect(combos).toHaveLength(2) // [1,2,3] and [1,3,2]
    expect(combos.every((c) => c[0] === 1)).toBe(true)
  })
})

// ── helpers ────────────────────────────────────────────────────────────────
function moneyOn(pool: FrozenPool, combo: number[]): number {
  return pool.combinations.find(
    (c) => c.combination.length === combo.length && c.combination.every((n, i) => n === combo[i]),
  )?.money ?? 0
}

function emptyPools(settings: PoolSettings): import('@/contracts').FrozenPools {
  void settings
  const mk = (type: PoolType): FrozenPool => ({ type, grossPool: 0, netPool: 0, combinations: [] })
  return {
    win: mk('win'),
    place: mk('place'),
    show: mk('show'),
    exacta: mk('exacta'),
    quinella: mk('quinella'),
    trifecta: mk('trifecta'),
  }
}
