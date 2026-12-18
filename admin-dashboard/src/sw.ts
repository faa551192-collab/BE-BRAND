import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
// App shell precache only. API responses are NEVER cached (privacy):
// no runtime route matches /api, navigations under /api are excluded
// from the SPA fallback, and legacy API caches are purged on activate.
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
const shell = createHandlerBoundToURL('/index.html')
type FetchEvt = Event & { request: Request; respondWith: (r: Promise<Response>) => void }
type ExtendEvt = Event & { waitUntil: (p: Promise<unknown>) => void }
self.addEventListener('fetch', (e) => {
  const event = e as FetchEvt
  const url = new URL(event.request.url)
  if (url.pathname.startsWith('/api/')) return // network only, no cache
  if (event.request.mode === 'navigate')
    event.respondWith(shell({ event, request: event.request, url, params: undefined }))
})
self.addEventListener('activate', (e) => {
  const event = e as ExtendEvt
  event.waitUntil((async () => {
    for (const key of await caches.keys())
      if (key.includes('api')) await caches.delete(key)
    await (self as unknown as { clients: { claim: () => Promise<void> } }).clients.claim()
  })())
})
