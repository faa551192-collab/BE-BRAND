import { precacheAndRoute } from 'workbox-precaching'
// App shell precache only. API responses are NEVER cached (privacy).
precacheAndRoute(self.__WB_MANIFEST)
