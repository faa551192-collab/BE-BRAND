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

self.addEventListener('install', () => void self.skipWaiting())
self.addEventListener('activate', (event: any) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event: any) => {
  let title = 'Be Brand'
  let body = ''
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
