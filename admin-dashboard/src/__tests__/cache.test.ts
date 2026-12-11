/**
 * Phase 21 Priority 1: service-worker cache privacy fix.
 * clearAllCaches() must delete every CacheStorage entry and must
 * never throw — logout depends on it succeeding silently.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearAllCaches } from '../lib/cache'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('clearAllCaches', () => {
  it('deletes every cache name, including the old be-brand-api cache', async () => {
    const deleted: string[] = []
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => ['be-brand-api', 'workbox-precache-v2', 'other']),
      delete: vi.fn(async (name: string) => {
        deleted.push(name)
        return true
      }),
    })
    await clearAllCaches()
    expect(deleted.sort()).toEqual(['be-brand-api', 'other', 'workbox-precache-v2'])
  })

  it('resolves when there are no caches', async () => {
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
    })
    await expect(clearAllCaches()).resolves.toBeUndefined()
  })

  it('resolves when the caches API is undefined (non-browser env)', async () => {
    // jsdom has no caches global; ensure the helper guards for it.
    expect(typeof (globalThis as { caches?: unknown }).caches).toBe('undefined')
    await expect(clearAllCaches()).resolves.toBeUndefined()
  })

  it('never throws when keys() or delete() reject', async () => {
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => {
        throw new Error('storage unavailable')
      }),
      delete: vi.fn(async () => {
        throw new Error('delete failed')
      }),
    })
    await expect(clearAllCaches()).resolves.toBeUndefined()

    vi.stubGlobal('caches', {
      keys: vi.fn(async () => ['be-brand-api']),
      delete: vi.fn(async () => {
        throw new Error('delete failed')
      }),
    })
    await expect(clearAllCaches()).resolves.toBeUndefined()
  })
})
