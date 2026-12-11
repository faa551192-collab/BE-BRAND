/**
 * CacheStorage helpers (Phase 21 Priority 1 — service-worker privacy fix).
 *
 * The old service worker cached GET /api/v1 responses (cache name
 * 'be-brand-api') with no clear on logout, so student/finance data
 * stayed retrievable from the cache after logout. The runtimeCaching
 * entry is gone from vite.config.ts, and this helper wipes every
 * CacheStorage entry on logout so nothing sensitive lingers.
 *
 * Every function here must NEVER throw: logout must succeed even
 * when the Cache API is unavailable (non-browser env, old browser,
 * or a cache that refuses to delete).
 */
export async function clearAllCaches(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    const names = await caches.keys()
    await Promise.all(
      names.map((name) => caches.delete(name).catch(() => false)),
    )
  } catch {
    // Logout / cleanup must never fail because of the cache.
  }
}
