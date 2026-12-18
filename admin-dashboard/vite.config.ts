import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Phase H5: PWA (Progressive Web App = the site installs like an
    // app + works offline). vite-plugin-pwa generates the manifest and
    // a service worker (a background script the browser runs to cache
    // the app shell and recent API reads). "autoUpdate" = the worker
    // updates itself when a new build is deployed.
    VitePWA({
      registerType: 'prompt',
      // main.tsx registers /sw.js itself; the plugin's injected
      // registerSW.js was a duplicate registration + request.
      injectRegister: false,
      // Phase 23A: custom SW (src/sw.ts) for Web Push handlers.
      // Still precache-only: no runtime API caching (Phase 21 fix).
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'BE BRAND — إدارة المركز',
        short_name: 'BE BRAND',
        description: 'Be Brand • In English — إدارة المنظمة والطلاب والحضور والمالية',
        lang: 'ar',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#0C3538',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/apple-touch-icon.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'apple touch icon',
          },
        ],
      },
      injectManifest: {
        // Precache the built app shell (JS/CSS/HTML/icons) only.
        // Phase 21 Priority 1 (launch-blocking privacy fix): API
        // responses are NEVER cached — the old runtimeCaching entry
        // for GET /api/v1 (NetworkFirst, cache 'be-brand-api',
        // 1h) kept student/finance data retrievable from the
        // cache after logout. It is removed entirely; offline
        // reads fall back to the app shell, not to stale data.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // html5-qrcode chunk (~368K raw) loads only for QR scanning;
        // precaching it taxed every first install on low-end phones.
        // Same for the lazy English string table: Arabic is the
        // default, so first install skips it; switching to English
        // fetches it once (then the HTTP cache keeps it). If that
        // fetch fails offline, the provider falls back to Arabic.
        // Motion chunks are NOT ignored (Fix Round 3.1): excluding
        // features-animation while precached chunks static-imported
        // it blanked the app offline. Precache is not first load —
        // it does not add to initial JS; it only makes the async
        // animation features available offline. The lite m entry
        // (lib/motion-lite) also makes feature failure non-fatal.
        globIgnores: ['**/esm-*.js', '**/strings-en-*.js'],
        // Purge caches from older service workers (notably the old
        // 'be-brand-api' cache) when this worker activates — so
        // browsers that already installed the old worker drop the
        // stale API cache on their next visit after deploy.
      },
    }),
  ],
  build: {
    // No modulepreload polyfill in the entry chunk (modern Android
    // Chrome supports it natively); keeps initial JS lean.
    modulePreload: { polyfill: false },
    target: 'es2022',
    reportCompressedSize: false,
    rollupOptions: {
      output: {
        // Vendor chunks (perf pass): libraries that change only on
        // dependency upgrades get their own long-lived cached files,
        // so an app-only deploy re-downloads just the app chunk
        // (and the PWA precache diff stays small) instead of the
        // whole ~850 kB main bundle. Only packages already in the
        // main bundle are listed — forcing a lazy-only package
        // (lucide icons, radix tabs, react-table, html5-qrcode)
        // into a vendor chunk would pull it into first load.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          // NOTE: no manual motion chunk — forcing one pulls it into
          // the entry modulepreload (measured 508 KiB initial).
          if (
            /node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(
              id,
            )
          )
            return 'vendor-react'
          if (id.includes('node_modules/@tanstack/react-query/') || id.includes('node_modules/@tanstack/query-core/'))
            return 'vendor-query'
          // zod/react-hook-form/motion/lucide stay in the lazy route
          // chunks that use them — motion is 0 bytes initial.
          return undefined
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Dev-only convenience: the real API lives on :8000.
      '/api': 'http://localhost:8000',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    // Phase 17 Step 8: every test mounts the app, and the mount now
    // probes the session over the network (GET /auth/me, then one
    // silent refresh on 401) before the login form appears — under
    // full-suite parallelism the 5s default was too tight for the
    // heaviest UI tests (two proved timeouts at 5s, both pass alone).
    testTimeout: 10000,
    // Unit tests live under src/ only. The Playwright end-to-end specs
    // in e2e/ use Playwright's own test() runner — Vitest must NOT try
    // to collect them (CI run #315 failed exactly on that: "Playwright
    // Test did not expect test() to be called here").
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
})
