/**
 * TRS simulated public pool generation (PRD §8.2).
 *
 * Builds crowd money per pool from model probabilities distorted by market
 * noise: crowd weight for outcome o = p_o^γ · exp(ε), with longshot-bias
 * exponent γ = 0.92 and ε ~ Normal(0, marketNoiseSigma). Exotic combination
 * probabilities use Harville from pWin. A separate market seed drives the
 * noise so pool movement is reproducible independent of the race seed.
 *
 * Winning-ticket guarantee (v1): after the race, if the winning combination
 * holds zero crowd money, the engine retroactively assigns a minimum $2 ticket
 * (applied at settlement, see payouts.ts).
 *
 * Pre-race movement: K snapshots (default 6) of pools growing 20%→100% of final
 * size with per-snapshot noise, ending at the frozen final pools.
 */

import type {
  Bet,
  FrozenPool,
  FrozenPools,
  GeneratePoolsInput,
  PoolsOutput,
  PoolSnapshot,
  PoolCombination,
} from '@/contracts'
import type { PoolType } from '@/contracts/enums'
import { createRng } from '@/core/rng'
import { harvilleExacta, harvilleTrifecta } from '@/core/math'
import { modelWeights } from '@/data'

const SHARES = modelWeights.marketModel.poolShares
const GAMMA = modelWeights.marketModel.longshotBiasGamma

/** All combinations for a pool type given the field (program numbers). */
function combinationsFor(type: PoolType, field: number[]): number[][] {
  switch (type) {
    case 'win':
    case 'place':
    case 'show':
      return field.map((p) => [p])
    case 'exacta':
      // ordered pairs
      return field.flatMap((a) => field.filter((b) => b !== a).map((b) => [a, b]))
    case 'quinella':
      // unordered pairs (a < b)
      return field.flatMap((a, i) =>
        field.slice(i + 1).filter((b) => b !== a).map((b) => [a, b]),
      )
    case 'trifecta':
      // ordered triples
      return field.flatMap((a) =>
        field
          .filter((b) => b !== a)
          .flatMap((b) =>
            field.filter((c) => c !== a && c !== b).map((c) => [a, b, c]),
          ),
      )
  }
}

/** The model probability of a combination winning its pool (Harville for exotics). */
function comboProbability(type: PoolType, combo: number[], pWin: Record<number, number>): number {
  const programs = Object.keys(pWin).map(Number)
  const p = programs.map((k) => pWin[k]!)
  const idx = (prog: number) => programs.indexOf(prog)
  switch (type) {
    case 'win':
    case 'place':
    case 'show':
      return pWin[combo[0]!] ?? 0
    case 'exacta':
      return harvilleExacta(p, idx(combo[0]!), idx(combo[1]!))
    case 'quinella': {
      // either order
      const a = idx(combo[0]!)
      const b = idx(combo[1]!)
      return harvilleExacta(p, a, b) + harvilleExacta(p, b, a)
    }
    case 'trifecta':
      return harvilleTrifecta(p, idx(combo[0]!), idx(combo[1]!), idx(combo[2]!))
  }
}

/** Build one pool's combinations with crowd money distributed by p^γ·exp(ε). */
function buildPool(
  type: PoolType,
  field: number[],
  pWin: Record<number, number>,
  settings: GeneratePoolsInput['settings'],
  rng: ReturnType<typeof createRng>,
): FrozenPool {
  const combos = combinationsFor(type, field)
  const sigma = settings.marketNoiseSigma
  // Raw crowd weights (unnormalized).
  const weights = combos.map((combo) => {
    const prob = comboProbability(type, combo, pWin)
    const eps = rng.gaussian(0, sigma)
    return Math.max(1e-6, Math.pow(prob, GAMMA) * Math.exp(eps))
  })
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  // Total gross pool for this type = publicPoolScale × share.
  const gross = settings.publicPoolScale * (SHARES[type] ?? 0.1)
  const combinations: PoolCombination[] = combos.map((combo, i) => ({
    combination: combo,
    money: (weights[i]! / totalWeight) * gross,
  }))
  const grossPool = combinations.reduce((a, c) => a + c.money, 0)
  const takeout = takeoutFor(type, settings)
  return {
    type,
    grossPool,
    netPool: grossPool * (1 - takeout),
    combinations,
  }
}

/** Takeout fraction for a pool type from settings (PRD §8.3 defaults). */
export function takeoutFor(type: PoolType, settings: GeneratePoolsInput['settings']): number {
  const t = settings.takeout
  switch (type) {
    case 'win':
    case 'place':
    case 'show':
      return t.winPlaceShow
    case 'exacta':
      return t.exacta
    case 'quinella':
      return t.quinella
    case 'trifecta':
      return t.trifecta
  }
}

/** Fold user bets into the relevant pool combinations (PRD FR-5.5).
 *  Adds money to matched combinations and gross; net is recomputed by caller. */
function applyUserBets(
  pools: FrozenPools,
  userBets: Bet[] | undefined,
): FrozenPools {
  if (!userBets || userBets.length === 0) return pools
  const result: FrozenPools = { ...pools }
  for (const bet of userBets) {
    const target = poolForBet(bet.type)
    if (!target) continue
    const pool = result[target]!
    const combos = betCombinations(bet)
    for (const combo of combos) {
      const match = pool.combinations.find(
        (c) =>
          c.combination.length === combo.length &&
          c.combination.every((n, i) => n === combo[i]),
      )
      if (match) match.money += bet.costPer2
      else pool.combinations.push({ combination: combo, money: bet.costPer2 })
      pool.grossPool += bet.costPer2
    }
  }
  return result
}

/** Map a bet type to the pool it feeds (boxes/keys resolve to their base pool). */
function poolForBet(type: Bet['type']): PoolType | null {
  switch (type) {
    case 'win':
      return 'win'
    case 'place':
      return 'place'
    case 'show':
      return 'show'
    case 'exacta':
    case 'exacta_box':
      return 'exacta'
    case 'quinella':
      return 'quinella'
    case 'trifecta':
    case 'trifecta_box':
    case 'trifecta_key':
      return 'trifecta'
  }
}

/** Expand a bet into its $2 combinations (PRD §8.1). */
export function betCombinations(bet: Bet): number[][] {
  const s = bet.selections
  switch (bet.type) {
    case 'win':
    case 'place':
    case 'show':
    case 'exacta':
    case 'quinella':
    case 'trifecta':
      return [s]
    case 'exacta_box':
      // all ordered pairs from selections
      return s.flatMap((a, i) => s.slice(i + 1).flatMap((b) => [[a, b], [b, a]]))
    case 'trifecta_box':
      // all ordered triples from selections
      return s.flatMap((a, i) =>
        s.flatMap((b, j) => (j === i ? [] : s.flatMap((c, k) => (k === i || k === j ? [] : [[a, b, c]])))),
      )
    case 'trifecta':
      return [s]
    case 'trifecta_key':
      // key horse first, then all ordered pairs of the rest for 2nd/3rd
      const [key, ...rest] = s
      if (!key || rest.length < 2) return rest.length >= 2 ? [s] : []
      return rest.flatMap((b, i) => rest.flatMap((c, j) => (j === i ? [] : [[key, b, c]])))
    default:
      return [s]
  }
}

/** Generate reproducible simulated public pools + pre-race movement (§8.2). */
export const generatePools = (input: GeneratePoolsInput): PoolsOutput => {
  const { pWin, settings, fieldPrograms, marketSeed } = input
  const snapshotCount = input.snapshotCount ?? 6
  const rng = createRng(marketSeed)

  // Build the final frozen pools (full crowd money).
  const types: PoolType[] = ['win', 'place', 'show', 'exacta', 'quinella', 'trifecta']
  const frozen = {} as FrozenPools
  for (const type of types) {
    frozen[type] = buildPool(type, fieldPrograms, pWin, settings, rng)
  }
  const withBets = applyUserBets(frozen, input.userBets)
  // Recompute net pools after user bets changed gross.
  for (const type of types) {
    const pool = withBets[type]!
    pool.netPool = pool.grossPool * (1 - takeoutFor(type, settings))
  }

  // Pre-race movement snapshots: pools grow 20%→100%, with per-snapshot noise.
  const snapshots: PoolSnapshot[] = []
  for (let i = 0; i < snapshotCount; i++) {
    const fraction = 0.2 + (0.8 * i) / (snapshotCount - 1)
    const snapRng = rng.fork(`snap-${i}`)
    const snapPools: Partial<FrozenPools> = {}
    for (const type of types) {
      const full = withBets[type]!
      const noiseScale = 1 + snapRng.gaussian(0, settings.marketNoiseSigma * 0.5)
      snapPools[type] = {
        ...full,
        grossPool: full.grossPool * fraction * noiseScale,
        netPool: full.grossPool * fraction * noiseScale * (1 - takeoutFor(type, settings)),
        combinations: full.combinations.map((c) => ({
          ...c,
          money: c.money * fraction * noiseScale,
        })),
      }
    }
    // Win odds + probables at this snapshot.
    const winOdds = winOddsFromPool(snapPools.win!, settings)
    const exactaProbables = probablesFor(snapPools.exacta!, settings)
    const quinellaProbables = probablesFor(snapPools.quinella!, settings)
    snapshots.push({
      index: i,
      fraction,
      pools: snapPools,
      winOdds,
      exactaProbables,
      quinellaProbables,
    })
  }

  return { snapshots, frozen: withBets }
}

/** Derive win odds-to-1 per program number from a win pool (PRD §8.4). */
export function winOddsFromPool(
  winPool: FrozenPool,
  settings: GeneratePoolsInput['settings'],
): Record<number, number> {
  const odds: Record<number, number> = {}
  for (const c of winPool.combinations) {
    const prog = c.combination[0]!
    const net = winPool.netPool
    const payoutPer2 = c.money > 0 ? (2 * net) / c.money : 0
    // odds-to-1 = (payout/2) - 1
    odds[prog] = Math.max(0.1, payoutPer2 / 2 - 1)
  }
  void settings
  return odds
}

/** Probable $2 payouts for an exotic pool (exacta/quinella), keyed (PRD §8.4). */
export function probablesFor(
  pool: FrozenPool,
  settings: GeneratePoolsInput['settings'],
): Record<string, number> {
  const out: Record<string, number> = {}
  const net = pool.netPool
  for (const c of pool.combinations) {
    const payout = c.money > 0 ? (2 * net) / c.money : 0
    const key =
      pool.type === 'quinella'
        ? [...c.combination].sort((a, b) => a - b).join('|')
        : c.combination.join(',')
    out[key] = Math.round(payout * 100) / 100
  }
  void settings
  return out
}
