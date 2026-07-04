/**
 * TRS project repository — high-level API for the state/UI layer (PRD §10, FR-1.1).
 *
 * Wraps the Dexie low-level ops with creation, defaults, duplication, and
 * quota-error handling so callers don't touch IndexedDB directly.
 */

import { v4 as uuid } from 'uuid'
import { poolSettingsSchema } from '@/contracts/schemas'
import type { Project } from '@/contracts'
import { neutralMeet } from '@/data'
import {
  db,
  putProject,
  getProject,
  getAllProjects,
  deleteProject,
} from './db'

/** Build a fresh empty project with neutral meet + default pool settings. */
export function createProject(name: string): Project {
  const today = new Date().toISOString().slice(0, 10)
  return {
    id: uuid(),
    name,
    horses: [],
    races: [],
    meetFactors: [structuredCloneSafe(neutralMeet)],
    poolSettings: poolSettingsSchema.parse({}),
    bets: [],
    results: [],
    createdAt: today,
    updatedAt: today,
  }
}

/**
 * structuredClone fallback for the neutral meet (some test environments lack
 * structuredClone; JSON round-trip is safe here since the meet is plain data).
 */
function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * Persist a project, refreshing updatedAt and validating shape (PRD §10, NFR-5).
 * Throws on validation failure; callers catch and surface a message.
 */
export async function saveProject(project: Project): Promise<void> {
  const updated: Project = {
    ...project,
    updatedAt: new Date().toISOString().slice(0, 10),
  }
  await putProject(updated)
}

/** Load a project by id. */
export async function loadProject(id: string): Promise<Project | undefined> {
  return getProject(id)
}

/** List all projects, newest-updated first. */
export async function listProjects(): Promise<Project[]> {
  return getAllProjects()
}

/**
 * Duplicate a project with a new project id and "(copy)" name suffix (FR-1.1).
 * Entity ids are preserved (safe because they're unique within a project and
 * the duplicate lives in a separate project id-space).
 */
export async function duplicateProject(
  id: string,
): Promise<Project | undefined> {
  const original = await getProject(id)
  if (!original) return undefined
  const today = new Date().toISOString().slice(0, 10)
  const copy: Project = {
    ...JSON.parse(JSON.stringify(original)) as Project,
    id: uuid(),
    name: `${original.name} (copy)`,
    createdAt: today,
    updatedAt: today,
  }
  await putProject(copy)
  return copy
}

/** Delete a project outright (FR-1.1, §10). */
export async function removeProject(id: string): Promise<void> {
  await deleteProject(id)
}

/**
 * Detect an IndexedDB quota-exceeded error and return a user-actionable
 * message guiding export/delete (edge case E13, NFR-5). Returns null if the
 * error is not a quota error.
 */
export function handleQuotaError(error: unknown): string | null {
  const msg = error instanceof Error ? error.message : String(error)
  const name = (error as { name?: string })?.name ?? ''
  const isQuota =
    name === 'QuotaExceededError' ||
    name === 'QuotaExceeded' ||
    /quota/i.test(msg)
  if (!isQuota) return null
  return (
    'Browser storage is full. Export one or more projects to a JSON file and/or ' +
    'delete projects you no longer need, then try again. TRS stores all data ' +
    'locally in this browser (no cloud sync in v1).'
  )
}

/** Wipe ALL TRS data (both stores). Used by tests + an eventual "reset app". */
export async function wipeAll(): Promise<void> {
  await db.projects.clear()
  await db.meta.clear()
}
