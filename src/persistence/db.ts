/**
 * TRS Dexie (IndexedDB) database — local-first persistence (PRD §10).
 *
 * Projects are the top-level unit; each Project is stored as one object
 * containing its horses, races, meetFactors, poolSettings, bets, and results
 * inline (per the Project schema). A small `meta` store holds app-level flags
 * such as the first-launch disclaimer acknowledgement (AT-16).
 *
 * Storage is browser-only; no server, no accounts (§10, §11).
 */

import Dexie, { type Table } from 'dexie'
import type { Project } from '@/contracts'

/** App-level key/value flag (e.g. first-launch disclaimer ack, AT-16). */
export interface MetaEntry {
  key: string
  value: unknown
  updatedAt: string
}

/** TRS IndexedDB schema. Two object stores: projects + meta. */
export class TrsDatabase extends Dexie {
  projects!: Table<Project, string>
  meta!: Table<MetaEntry, string>

  constructor(name = 'trs') {
    super(name)
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      meta: 'key',
    })
  }
}

/** Singleton app database. */
export const db = new TrsDatabase('trs')

// ── low-level project operations ───────────────────────────────────────────

/** Insert or replace a whole project by id. */
export async function putProject(project: Project): Promise<void> {
  await db.projects.put(project)
}

/** Load a project by id; undefined if absent. */
export async function getProject(id: string): Promise<Project | undefined> {
  return db.projects.get(id)
}

/** List all projects, newest-updated first. */
export async function getAllProjects(): Promise<Project[]> {
  const all = await db.projects.toArray()
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

/** Delete a project by id. */
export async function deleteProject(id: string): Promise<void> {
  await db.projects.delete(id)
}

// ── meta (app flags) ───────────────────────────────────────────────────────

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  const entry = await db.meta.get(key)
  return entry?.value as T | undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value, updatedAt: new Date().toISOString() })
}
