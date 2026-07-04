/**
 * TRS manual entry form builders (PRD FR-2.1, FR-2.2).
 *
 * These return blank-but-typed drafts the UI binds to a form. Defaults are
 * sensible so a user can fill only the required fields and validate. They are
 * Partial<T> because required nested fields (callPositions, fractionalTimes)
 * start empty and get filled in as the user types.
 */

import { v4 as uuid } from 'uuid'
import type { FractionalTimes, Horse, PastPerformance, Provenance } from '@/contracts'

// A small palette of pleasant, distinguishable silk colors (PRD §5.2 silksColor).
const SILKS_PALETTE = [
  '#e63946', '#1d3557', '#2a9d8f', '#e9c46a', '#f4a261', '#264653',
  '#6a4c93', '#1982c4', '#8ac926', '#ff595e', '#ffca3a', '#8d99ae',
  '#b5179e', '#7209b7', '#4cc9f0', '#06d6a0',
] as const

/** Pick a silk color not already in `taken`. */
export function assignSilksColor(taken: string[]): string {
  const takenSet = new Set(taken)
  for (const c of SILKS_PALETTE) {
    if (!takenSet.has(c)) return c
  }
  // All palette colors taken: fall back to a deterministic pick.
  return SILKS_PALETTE[taken.length % SILKS_PALETTE.length]!
}

/** Blank horse form draft (FR-2.1). */
export function emptyHorseDraft(provenance: Provenance): Partial<Horse> {
  return {
    id: uuid(),
    name: '',
    age: 4,
    sex: 'colt',
    defaultTrainer: '',
    defaultJockey: '',
    runningStyle: 'E',
    silksColor: assignSilksColor([]),
    provenance,
    pastPerformances: [],
  }
}

/**
 * Blank past-performance form draft (FR-2.2).
 * Typed as `Partial<PastPerformance>` so the UI can bind a half-filled form;
 * nested required fields like fractionalTimes default to empty and get filled
 * in as the user types, then validated before persistence.
 */
export function emptyPastPerformanceDraft(
  provenance: Provenance,
  todayIso: string,
): Partial<PastPerformance> {
  const draft = {
    id: uuid(),
    provenance,
    importedAt: todayIso,
    raceDate: '',
    trackCode: '',
    raceNumber: undefined,
    distanceFurlongs: 6,
    surface: 'dirt',
    trackCondition: 'fast',
    classLevel: 'allowance',
    fieldSize: 8,
    trackVariant: 0,
    postPosition: 1,
    weightCarriedLbs: 120,
    callPositions: { start: 1, quarter: 1, half: 1, stretch: 1, finish: 1 },
    beatenLengthsAtCalls: { finish: 0 },
    fractionalTimes: {} as Partial<FractionalTimes>,
    finalTimeSec: undefined,
    finishPosition: 1,
    marginLengths: 0,
    troubleFlags: [],
  }
  return draft as Partial<PastPerformance>
}
