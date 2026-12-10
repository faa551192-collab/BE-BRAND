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
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'BE BRAND — English',
        short_name: 'BE BRAND',
        description: 'Be Brand • In English — إدارة المنظمة والطلاب والحضور والمالية',
        lang: 'ar',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f5f2eb',
        theme_color: '#f5f2eb',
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
      workbox: {
        // Precache the built app shell (JS/CSS/HTML/icons).
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        runtimeCaching: [
          {
            // API reads (GET /api/v1/…): try the network first, fall
            // back to the last cached response when offline. Only GET
            // requests are cached — writes always go to the network.
            urlPattern: /\/api\/v1\//,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'be-brand-api',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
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
