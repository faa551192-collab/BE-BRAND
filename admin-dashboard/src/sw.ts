/**
 * Phase 23A service worker (injectManifest): precaches the app shell
 * ONLY and handles Web Push. Phase 21 privacy fix stands: NO runtime
 * caching of /api/v1 responses, ever. Old caches are purged on
 * activation via cleanupOutdatedCaches.
 */
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const self: any

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// Navigations are NETWORK-FIRST (Dec 14 cream-shell incident): the old
// precached index.html kept serving the previous identity after deploy.
// HTML is excluded from precache (vite.config globIgnores); online users
// always get the fresh shell, offline falls back to the last shell seen.
const SHELL_CACHE = 'be-brand-shell-v2'
self.addEventListener('fetch', (event: any) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((res: Response) => {
        if (res.ok && (res.headers.get('content-type') ?? '').includes('text/html')) {
          const copy = res.clone()
          void caches.open(SHELL_CACHE).then((c: Cache) => c.put('/index.html', copy))
        }
        return res
      })
      .catch(async () => {
        const cache = await caches.open(SHELL_CACHE)
        return (await cache.match('/index.html')) ?? Response.error()
      }),
  )
})

self.addEventListener('install', () => void self.skipWaiting())
self.addEventListener('activate', (event: any) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event: any) => {
  // Neutral fallback title: the payload normally carries the
  // org-scoped title; another teacher's student must not get a
  // platform-brand notification if it ever goes missing.
  let title = 'إشعار جديد'
  let body: string
  try {
    const data = event.data?.json() as { title?: string; body?: string }
    title = data.title ?? title
    body = data.body ?? ''
  } catch {
    body = event.data?.text() ?? ''
  }
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: '/icons/icon-192.png' }),
  )
})

self.addEventListener('notificationclick', (event: any) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients: any) => {
      if (clients[0]) return clients[0].focus()
      return self.clients.openWindow('/')
    }),
  )
})
