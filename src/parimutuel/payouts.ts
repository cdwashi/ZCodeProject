/**
 * TRS parimutuel payout math (PRD §8.3, AT-9).
 *
 * For each pool: takeout → net, then pool-type-specific payout formulas, then
 * breakage (round $2 payouts down to nearest $0.20), then $2.20 minimum with
 * "minus pool (synthetic)" logging. User bets settle at the computed payouts;
 * scratched-horse bets refund in full (edge case E6, handled by caller
 * filtering the field before settlement).
 *
 * Winning-ticket guarantee (v1, §8.2): if a winning combination holds zero
 * crowd money, assign a synthetic $2 ticket taken proportionally from other
 * combinations and log the adjustment.
 */

import type {
  Bet,
  BetSettlement,
  FrozenPool,
  PayoutEntry,
  PayoutTable,
  SettleInput,
  SettleOutput,
} from '@/contracts'
import type { PoolType } from '@/contracts/enums'
import { betCombinations } from './pools'

const MIN_PAYOUT = 2.2

/** Round a per-$2 payout down to the nearest $0.20 (breakage, PRD §8.3). */
function breakage(payoutPer2: number): number {
  // breakageDenomination is per $1 (0.10), so per-$2 step is 0.20.
  return Math.floor(payoutPer2 / 0.2) * 0.2
}

/** Apply breakage + $2.20 minimum; return payout + any adjustment note. */
function finalizePayout(
  rawPayoutPer2: number,
): { payout: number; note?: string } {
  let payout = breakage(rawPayoutPer2)
  let note: string | undefined
  if (payout < MIN_PAYOUT) {
    payout = MIN_PAYOUT
    note = 'minus pool (synthetic)'
  }
  return { payout: Math.round(payout * 100) / 100, note }
}

/** Find the money on a combination in a pool (0 if absent). */
function moneyOnCombo(pool: FrozenPool, combo: number[]): number {
  const match = pool.combinations.find(
    (c) =>
      c.combination.length === combo.length &&
      c.combination.every((n, i) => n === combo[i]),
  )
  return match?.money ?? 0
}

/** Apply the winning-ticket guarantee: ensure the winner has ≥ $2 (§8.2). */
function guaranteeWinner(
  pool: FrozenPool,
  winningCombo: number[],
  adjustments: string[],
  poolName: string,
): void {
  const money = moneyOnCombo(pool, winningCombo)
  if (money <= 0) {
    // Assign a synthetic $2 taken proportionally from other combinations.
    const others = pool.combinations.filter((c) => c.money > 0)
    const totalOther = others.reduce((a, c) => a + c.money, 0)
    if (totalOther > 0) {
      for (const c of others) c.money -= (c.money / totalOther) * 2
    }
    pool.combinations.push({ combination: winningCombo, money: 2 })
    pool.grossPool += 2
    adjustments.push(
      `${poolName}: winning combination [${winningCombo.join(',')}] had $0 crowd money; assigned synthetic $2 ticket.`,
    )
  }
}

/** Compute Win payout(s) (PRD §8.3). */
function winPayouts(pool: FrozenPool, winner: number): PayoutEntry[] {
  const money = moneyOnCombo(pool, [winner])
  const raw = money > 0 ? (2 * pool.netPool) / money : MIN_PAYOUT
  const { payout, note } = finalizePayout(raw)
  return [{ pool: 'win', combination: [winner], payoutPer2: payout, note }]
}

/** Compute Place payouts (PRD §8.3): split net across top-2 finishers. */
function placePayouts(pool: FrozenPool, first: number, second: number): PayoutEntry[] {
  const money1 = moneyOnCombo(pool, [first])
  const money2 = moneyOnCombo(pool, [second])
  const payoutFor = (horse: number, money: number): PayoutEntry => {
    if (money <= 0) {
      const { payout, note } = finalizePayout(MIN_PAYOUT)
      return { pool: 'place', combination: [horse], payoutPer2: payout, note }
    }
    // profit pool = net − money(1st) − money(2nd); each side gets half.
    const profitPool = pool.netPool - money1 - money2
    const half = profitPool / 2
    const raw = 2 + (2 * half) / money
    const { payout, note } = finalizePayout(raw)
    return { pool: 'place', combination: [horse], payoutPer2: payout, note }
  }
  return [payoutFor(first, money1), payoutFor(second, money2)]
}

/** Compute Show payouts (PRD §8.3): split net three ways across top-3. */
function showPayouts(pool: FrozenPool, top3: number[]): PayoutEntry[] {
  const moneys = top3.map((h) => moneyOnCombo(pool, [h]))
  const payoutFor = (horse: number, money: number, idx: number): PayoutEntry => {
    if (money <= 0) {
      const { payout, note } = finalizePayout(MIN_PAYOUT)
      return { pool: 'show', combination: [horse], payoutPer2: payout, note }
    }
    const profitPool = pool.netPool - moneys.reduce((a, b) => a + b, 0)
    const third = profitPool / 3
    const raw = 2 + (2 * third) / money
    const { payout, note } = finalizePayout(raw)
    void idx
    return { pool: 'show', combination: [horse], payoutPer2: payout, note }
  }
  return top3.map((h, i) => payoutFor(h, moneys[i]!, i))
}

/** Compute an exotic pool payout (Exacta/Quinella/Trifecta) for the winning combo. */
function exoticPayout(
  pool: FrozenPool,
  type: 'exacta' | 'quinella' | 'trifecta',
  winningCombo: number[],
): PayoutEntry[] {
  const money = moneyOnCombo(pool, winningCombo)
  const raw = money > 0 ? (2 * pool.netPool) / money : MIN_PAYOUT
  const { payout, note } = finalizePayout(raw)
  return [{ pool: type, combination: winningCombo, payoutPer2: payout, note }]
}

/** Settle all user bets against the computed payouts (PRD §8.4). */
function settleBets(
  bets: Bet[],
  payouts: PayoutTable,
  officialOrder: number[],
  adjustments: string[],
): BetSettlement[] {
  const settlements: BetSettlement[] = []
  for (const bet of bets) {
    const stake = bet.totalCost
    const combos = betCombinations(bet)
    let returnAmount = 0
    let won = false
    for (const combo of combos) {
      const payout = payoutForCombo(bet, combo, payouts, officialOrder)
      if (payout > 0) {
        returnAmount += (bet.costPer2 / 2) * payout
        if (payout > 0) won = true
      }
    }
    // Refund if the bet involves a scratched horse is handled by the caller
    // (it removes such bets before settlement). Here, a bet with no winning
    // combo simply loses.
    const result = won ? 'win' : 'lose'
    settlements.push({
      betId: bet.id,
      result,
      stake,
      returnAmount: Math.round(returnAmount * 100) / 100,
      net: Math.round((returnAmount - stake) * 100) / 100,
      note: result === 'win' ? undefined : 'No winning combination',
    })
  }
  void adjustments
  return settlements
}

/** Look up the $2 payout for a bet's combination across the payout table. */
function payoutForCombo(
  bet: Bet,
  combo: number[],
  payouts: PayoutTable,
  officialOrder: number[],
): number {
  const [first, second, third] = officialOrder
  switch (bet.type) {
    case 'win':
      return combo[0] === first
        ? (payouts.win.find((p) => p.combination[0] === first)?.payoutPer2 ?? 0)
        : 0
    case 'place':
      return payouts.place.find((p) => p.combination[0] === combo[0])?.payoutPer2 ?? 0
    case 'show':
      return payouts.show.find((p) => p.combination[0] === combo[0])?.payoutPer2 ?? 0
    case 'exacta':
    case 'exacta_box':
      return comboMatches(combo, [first, second])
        ? (payouts.exacta.find((p) => arrayEq(p.combination, [first, second]))?.payoutPer2 ?? 0)
        : 0
    case 'quinella': {
      const winPair = payouts.quinella[0]?.combination ?? []
      return comboMatchesUnordered(combo, [first, second]) && winPair.length === 2
        ? (payouts.quinella[0]?.payoutPer2 ?? 0)
        : 0
    }
    case 'trifecta':
    case 'trifecta_box':
    case 'trifecta_key':
      return comboMatches(combo, [first, second, third])
        ? (payouts.trifecta.find((p) => arrayEq(p.combination, [first, second, third]))?.payoutPer2 ?? 0)
        : 0
  }
}

function arrayEq(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}
function comboMatches(combo: number[], target: number[]): boolean {
  return arrayEq(combo, target)
}
function comboMatchesUnordered(combo: number[], target: number[]): boolean {
  const sa = [...combo].sort((a, b) => a - b)
  const sb = [...target].sort((a, b) => a - b)
  return arrayEq(sa, sb)
}

/** Apply parimutuel math + settle bets (PRD §8.3). */
export const settlePayouts = (input: SettleInput): SettleOutput => {
  const { frozen, officialOrder, userBets } = input
  const adjustments: string[] = []
  const [first, second, third] = officialOrder
  const top3 = officialOrder.slice(0, 3)

  // Apply winning-ticket guarantees to each pool's winning combination.
  const pools = structuredCloneSafe(frozen)
  guaranteeWinner(pools.win, [first], adjustments, 'Win')
  guaranteeWinner(pools.place, [first], adjustments, 'Place')
  guaranteeWinner(pools.show, [first], adjustments, 'Show')
  guaranteeWinner(pools.exacta, [first, second], adjustments, 'Exacta')
  guaranteeWinner(pools.quinella, [...[first, second].sort((a, b) => a - b)], adjustments, 'Quinella')
  if (third !== undefined) guaranteeWinner(pools.trifecta, [first, second, third], adjustments, 'Trifecta')

  const payouts: PayoutTable = {
    win: winPayouts(pools.win, first),
    place: placePayouts(pools.place, first, second),
    show: top3.length === 3 ? showPayouts(pools.show, top3) : [],
    exacta: exoticPayout(pools.exacta, 'exacta', [first, second]),
    quinella: exoticPayout(pools.quinella, 'quinella', [...[first, second].sort((a, b) => a - b)]),
    trifecta: third !== undefined ? exoticPayout(pools.trifecta, 'trifecta', [first, second, third]) : [],
  }

  const settlements = settleBets(userBets, payouts, officialOrder, adjustments)
  return { payouts, settlements, adjustments }
}

/** structuredClone fallback (some environments lack it). */
function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

export type { PoolType }
