/**
 * DB-level round-trip tests using fake-indexeddb (jsdom lacks IndexedDB).
 * Each test builds a uniquely-named TrsDatabase instance for isolation and
 * deletes it in afterEach.
 */
import 'fake-indexeddb/auto'
import { describe, it, expect, afterEach } from 'vitest'
import { TrsDatabase } from './db'
import { createProject } from './repo'
import type { Project } from '@/contracts'

let testDb: TrsDatabase | null = null
const uniqueName = () => `trs-test-${Math.random().toString(36).slice(2)}`

afterEach(async () => {
  if (testDb) {
    await testDb.delete()
    testDb = null
  }
})

describe('TrsDatabase project round-trip (PRD §10)', () => {
  it('put → get returns the same project', async () => {
    testDb = new TrsDatabase(uniqueName())
    const p = createProject('Round Trip')
    await testDb.projects.put(p)
    const got = await testDb.projects.get(p.id)
    expect(got).toBeDefined()
    expect(got!.name).toBe('Round Trip')
  })

  it('getAllProjects returns inserted projects', async () => {
    testDb = new TrsDatabase(uniqueName())
    const a = createProject('A')
    const b = createProject('B')
    await testDb.projects.bulkPut([a, b])
    const all = await testDb.projects.toArray()
    expect(all).toHaveLength(2)
    const names = all.map((p) => p.name).sort()
    expect(names).toEqual(['A', 'B'])
  })

  it('delete removes a project', async () => {
    testDb = new TrsDatabase(uniqueName())
    const p = createProject('To Delete')
    await testDb.projects.put(p)
    await testDb.projects.delete(p.id)
    expect(await testDb.projects.get(p.id)).toBeUndefined()
  })

  it('meta store round-trips key/value flags', async () => {
    testDb = new TrsDatabase(uniqueName())
    await testDb.meta.put({
      key: 'disclaimer-ack',
      value: true,
      updatedAt: '2026-07-02',
    })
    const entry = await testDb.meta.get('disclaimer-ack')
    expect(entry?.value).toBe(true)
  })

  it('preserves nested horses/results through a put/get cycle', async () => {
    testDb = new TrsDatabase(uniqueName())
    const p: Project = {
      ...createProject('Nested'),
      horses: [
        {
          id: '00000000-0000-4000-8000-000000000010',
          name: 'Nested Horse',
          age: 5,
          sex: 'mare',
          defaultTrainer: 'T',
          defaultJockey: 'J',
          runningStyle: 'P',
          silksColor: '#aabbcc',
          provenance: 'manual',
          pastPerformances: [],
        },
      ],
    }
    await testDb.projects.put(p)
    const got = await testDb.projects.get(p.id)
    expect(got!.horses).toHaveLength(1)
    expect(got!.horses[0]!.name).toBe('Nested Horse')
    expect(got!.meetFactors[0]!.meetName).toBe('Neutral meet')
  })
})
