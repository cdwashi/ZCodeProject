/**
 * TRS contracts barrel — the single import surface for all domain types,
 * schemas, and engine signatures. Phase-1+ squads import from '@/contracts'.
 *
 * This module is intentionally side-effect free and contains only types,
 * zod schemas, and constant lookup tables — no runtime engine logic.
 */

// Enumerations (string unions + zod schemas + lookup tables)
export * from './enums'

// Zod-validated domain schemas + inferred types
export * from './schemas'

// Frozen engine function signatures + engine output types
export * from './interfaces'
