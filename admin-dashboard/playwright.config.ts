/**
 * Playwright config (Phase H5) — real-browser user journeys.
 *
 * "Playwright" = the browser-automation tool: it opens a real Chromium,
 * clicks like a user, and asserts what the user sees. Two projects run
 * the same journeys: RTL (Arabic, the default) and LTR (English).
 *
 * The config starts both servers itself: the backend API on :8001
 * (against the TEST database — never the dev DB) and the production
 * frontend preview on :4173 (so the tested code is the real build).
 * Ports 8000/5173 are left alone for the live demo.
 *
 * Browser: Playwright's own bundled Chromium (installed Phase 17
 * Step 10 via `npx playwright install chromium` — the sandbox proxy
 * no longer blocks the Playwright CDN). The config prefers it and
 * falls back to the system Chromium at /opt/meta-chromium/chrome
 * only when no bundled browser exists (that managed browser refuses
 * to start under Playwright). `--no-sandbox` is needed because the
 * sandbox runs as root.
 */
import { defineConfig, devices } from '@playwright/test'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * Phase 17 Step 10: prefer Playwright's own bundled Chromium
 * (~/.cache/ms-playwright/chromium-<version>/chrome-linux/chrome) — it is the
 * automation-grade browser. Fall back to the system Muse Browser at
 * /opt/meta-chromium/chrome only when no bundled Chromium exists.
 * (The managed browser refuses to start under Playwright: "Hatch
 * WebGL domain policy is required for browser startup", exit 13.)
 */
function bundledChromiumPath(): string | undefined {
  const base = join(process.env.HOME ?? '', '.cache', 'ms-playwright')
  if (!existsSync(base)) return undefined
  for (const dir of readdirSync(base)) {
    if (!dir.startsWith('chromium-')) continue
    for (const sub of ['chrome-linux64', 'chrome-linux']) {
      const p = join(base, dir, sub, 'chrome')
      if (existsSync(p)) return p
    }
  }
  return undefined
}

// System browser only as a last resort (it refuses under Playwright).
const fallbackExecutablePath = bundledChromiumPath()
  ? undefined
  : existsSync('/opt/meta-chromium/chrome')
    ? '/opt/meta-chromium/chrome'
    : undefined

function testDbUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL
  const envPath = join(__dirname, '..', 'backend', '.env')
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^TEST_DATABASE_URL=(.*)$/)
      if (m) return m[1].trim().replace(/^['"]|['"]$/g, '')
    }
  }
  throw new Error(
    'E2E needs a test database: set E2E_DATABASE_URL or TEST_DATABASE_URL in backend/.env',
  )
}

// Wave 2A: ports are env-configurable so the suite can run beside a
// dev/demo stack (or parallel agents) without reusing a stranger's
// server via reuseExistingServer. Defaults unchanged (8001/4173).
const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT ?? 8001)
const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT ?? 4173)

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global.setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }]]
    : [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${FRONTEND_PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      // Bundled Chromium needs no executablePath (Playwright finds
      // it itself); only point at the system browser as a fallback.
      ...(fallbackExecutablePath
        ? { executablePath: fallbackExecutablePath }
        : {}),
      args: ['--no-sandbox'],
    },
  },
  projects: [
    {
      name: 'chromium-rtl',
      use: { ...devices['Desktop Chrome'], locale: 'ar-EG' },
    },
    {
      name: 'chromium-ltr',
      use: { ...devices['Desktop Chrome'], locale: 'en-US' },
    },
  ],
  webServer: [
    {
      // Apply migrations first: pytest creates/drops the test DB schema
      // per run, so outside pytest the test DB is empty (no tables).
      // `alembic upgrade head` is idempotent — a no-op when already at head.
      // Local dev uses backend/venv; CI installs into system Python
      // (no venv) — resolve whichever exists (Phase B e2e-in-CI).
      command: existsSync(join(__dirname, '..', 'backend', 'venv', 'bin', 'python'))
        ? `venv/bin/alembic upgrade head && venv/bin/python -m uvicorn app.main:app --port ${BACKEND_PORT}`
        : `alembic upgrade head && python -m uvicorn app.main:app --port ${BACKEND_PORT}`,
      cwd: join(__dirname, '..', 'backend'),
      url: `http://localhost:${BACKEND_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        DATABASE_URL: testDbUrl(),
        // The preview origin (4173) is cross-origin to the API, so
        // the test backend must allow it explicitly — the local .env
        // sets no CORS_ALLOW_ORIGINS, and without this the browser
        // blocks every API call (login fails with a generic error).
        CORS_ALLOW_ORIGINS: `http://localhost:${FRONTEND_PORT}`,
      },
    },
    {
      // Rebuild first: VITE_API_URL is baked into the bundle at
      // build time, and the checked-in dist/ points at :8000 (the
      // demo/dev backend). The E2E backend runs on :8001 against
      // the TEST database — the seeded users exist nowhere else.
      command:
        `VITE_API_URL=http://localhost:${BACKEND_PORT}/api/v1 npm run build && npm run preview -- --port ${FRONTEND_PORT} --strictPort`,
      url: `http://localhost:${FRONTEND_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
