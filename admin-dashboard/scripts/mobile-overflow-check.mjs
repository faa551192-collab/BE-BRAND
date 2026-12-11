/**
 * Rendered mobile-overflow check (Phase 20B bug fix).
 *
 * Serves the production build with `vite preview`, logs in as a
 * SUPER_ADMIN against a route-intercepted mock API (no backend
 * needed), and measures in real Chromium whether the page overflows
 * horizontally at 360px and 1280px, in RTL (Arabic, default) and
 * LTR (English). Exits non-zero if any check fails.
 *
 * Usage:  node scripts/mobile-overflow-check.mjs
 * Requires: `npm run build` first; Playwright Chromium installed.
 */
import { spawn, execSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const PORT = 4173
const BASE = `http://localhost:${PORT}`

function findChromium() {
  const base = join(process.env.HOME ?? '', '.cache', 'ms-playwright')
  for (const dir of readdirSync(base)) {
    if (!dir.startsWith('chromium-')) continue
    for (const sub of ['chrome-linux', 'chrome-linux64']) {
      const exe = join(base, dir, sub, 'chrome')
      if (existsSync(exe)) return exe
    }
  }
  throw new Error('No Playwright Chromium found under ~/.cache/ms-playwright')
}

const ME_SUPER_ADMIN = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}

const json = (body, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

async function installApiMocks(page) {
  let loggedIn = false
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url()
    const method = route.request().method()
    if (url.endsWith('/auth/csrf')) {
      return route.fulfill({
        ...json({}),
        headers: { 'Set-Cookie': 'be-brand-csrf=test-csrf; Path=/' },
      })
    }
    if (url.endsWith('/auth/login') && method === 'POST') {
      loggedIn = true
      return route.fulfill(json({ status: 'ok', expires_in: 900 }))
    }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? route.fulfill(json(ME_SUPER_ADMIN))
        : route.fulfill(json({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401))
    }
    if (url.includes('/platform/stats')) {
      return route.fulfill(
        json({
          total_organizations: 2,
          organizations_by_status: { trial: 1, active: 1 },
          total_users: 12,
          total_students: 40,
          total_groups: 6,
          total_teachers: 4,
          total_payments_received_piasters: 250000,
          total_plans: 6,
        }),
      )
    }
    if (url.includes('/platform/organizations')) {
      return route.fulfill(
        json({
          items: [
            {
              organization_id: '11111111-1111-1111-1111-111111111111',
              name: 'مركز النور',
              slug: 'al-nour',
              subscription_status: 'trial',
              stored_status: 'trial',
              plan_name: 'Starter',
              plan_slug: 'starter',
              trial_ends_at: '2027-01-08T00:00:00Z',
              students_count: 3,
              created_at: '2026-12-09T00:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          per_page: 20,
        }),
      )
    }
    if (url.includes('/platform/plans')) {
      return route.fulfill(
        json([
          {
            id: 'plan-prep1',
            name: 'Prep 1',
            slug: 'prep1',
            description: '',
            grade_level: 'prep1',
            price_monthly_piasters: 13000,
            currency: 'EGP',
            trial_days: 30,
            max_students: null,
            max_groups: null,
            max_teachers: null,
            max_video_lessons: null,
            is_active: true,
            is_default: false,
            created_at: '2026-12-09T00:00:00Z',
            updated_at: '2026-12-09T00:00:00Z',
          },
        ]),
      )
    }
    if (url.includes('/notifications/unread-count')) {
      return route.fulfill(json({ unread_count: 0 }))
    }
    return route.fulfill(json({ error: { code: 'not_found', message: 'not found' } }, 404))
  })
}

async function login(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByPlaceholder('name@example.com').fill('admin@platform.example')
  // exact: the show-password button's aria-label («إظهار كلمة المرور»)
  // also contains this text, so a substring match resolves to 2 nodes.
  await page.getByLabel('كلمة المرور', { exact: true }).fill('secret123')
  await page.getByRole('button', { name: /دخول/ }).click()
  await page.getByText('إحصائيات المنصة').waitFor({ timeout: 15000 })
}

/** Measure overflow + cut-off elements for the current viewport. */
async function measure(page, label) {
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ label, name, ok, detail })
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const m = await page.evaluate(() => {
    const de = document.documentElement
    const header = document.querySelector('header')
    const bottomNav = document.querySelector('nav[aria-label], nav.fixed.bottom-0')
    const nav = [...document.querySelectorAll('nav')].find((n) =>
      n.className.includes('bottom-0'),
    )
    const title = [...document.querySelectorAll('h1')][0]
    const stats = [...document.querySelectorAll('main *')].filter(
      (el) => el.children.length === 0 && /ج\.م|EGP/.test(el.textContent ?? ''),
    )
    const headerRect = header?.getBoundingClientRect()
    const navItems = nav
      ? [...nav.querySelectorAll('a')].map((a) => {
          const r = a.getBoundingClientRect()
          return { text: a.textContent?.trim(), left: r.left, right: r.right }
        })
      : []
    return {
      innerWidth: window.innerWidth,
      docScrollWidth: de.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      headerWidth: headerRect?.width,
      headerRight: headerRect?.right,
      headerScrollWidth: header?.scrollWidth,
      title: title
        ? { text: title.textContent?.trim(), left: title.getBoundingClientRect().left, right: title.getBoundingClientRect().right }
        : null,
      navItems,
      statSample: stats.slice(0, 3).map((el) => {
        const r = el.getBoundingClientRect()
        return { text: el.textContent?.trim(), left: r.left, right: r.right }
      }),
    }
  })
  check('no horizontal page scroll', m.docScrollWidth <= m.innerWidth, `scrollWidth=${m.docScrollWidth} innerWidth=${m.innerWidth}`)
  check('body does not overflow', m.bodyScrollWidth <= m.innerWidth, `bodyScrollWidth=${m.bodyScrollWidth}`)
  check(
    'header fits in one row',
    (m.headerWidth ?? 0) <= m.innerWidth + 1 && (m.headerScrollWidth ?? 0) <= m.innerWidth + 1,
    `header width=${m.headerWidth} scrollWidth=${m.headerScrollWidth}`,
  )
  if (m.title) {
    check(
      'page title fully visible',
      m.title.left >= -1 && m.title.right <= m.innerWidth + 1,
      `"${m.title.text}" left=${m.title.left} right=${m.title.right}`,
    )
  }
  for (const item of m.navItems) {
    check(
      `bottom nav "${item.text}" inside viewport`,
      item.left >= -1 && item.right <= m.innerWidth + 1,
      `left=${item.left} right=${item.right}`,
    )
  }
  for (const s of m.statSample) {
    check(
      `stat "${s.text}" inside viewport`,
      s.left >= -1 && s.right <= m.innerWidth + 1,
      `left=${s.left} right=${s.right}`,
    )
  }
  return results
}

async function main() {
  const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: 'pipe',
  })
  let previewReady = false
  preview.stdout.on('data', (d) => {
    if (String(d).includes(String(PORT))) previewReady = true
  })
  preview.stderr.on('data', () => {})
  const deadline = Date.now() + 30000
  while (!previewReady && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200))
    try {
      execSync(`curl -sf -o /dev/null ${BASE}/`, { timeout: 2000 })
      previewReady = true
    } catch {
      /* not up yet */
    }
  }
  if (!previewReady) {
    preview.kill()
    console.error('FAIL  vite preview did not start')
    process.exit(1)
  }

  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--no-sandbox'],
  })
  let allOk = true
  try {
    const cases = [
      { width: 360, height: 800, lang: 'ar', label: '360px RTL (Arabic)' },
      { width: 360, height: 800, lang: 'en', label: '360px LTR (English)' },
      { width: 1280, height: 800, lang: 'ar', label: '1280px RTL (Arabic)' },
      { width: 1280, height: 800, lang: 'en', label: '1280px LTR (English)' },
    ]
    for (const c of cases) {
      console.log(`\n== ${c.label} ==`)
      const context = await browser.newContext({ viewport: { width: c.width, height: c.height } })
      const page = await context.newPage()
      await installApiMocks(page)
      await login(page)
      if (c.lang === 'en') {
        await page.getByRole('button', { name: 'English' }).click()
        await page.waitForFunction(() => document.documentElement.dir === 'ltr')
        await page.waitForTimeout(300)
      }
      const results = await measure(page, c.label)
      if (results.some((r) => !r.ok)) allOk = false
      await context.close()
    }
  } finally {
    await browser.close()
    preview.kill()
  }
  console.log(allOk ? '\nALL CHECKS PASSED' : '\nSOME CHECKS FAILED')
  process.exit(allOk ? 0 : 1)
}

main().catch((err) => {
  console.error('FAIL  check crashed:', err)
  process.exit(1)
})
