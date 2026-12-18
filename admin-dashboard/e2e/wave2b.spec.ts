/**
 * Batch F Wave 2b: W2.10 width regression, W2.4 tap audit +
 * keyboard flows, W2.5 rendered error kinds, W2.8 screenshots
 * (clean names). Runs AR RTL + EN LTR.
 *
 * W2.10 construction proof: thresholds are ratio-based. A form
 * input must be >= 90% of its container and every key element
 * >= 50% of expected/container width. The old 100%->10% bug
 * produced ratio 0.10, which fails both thresholds by a wide
 * margin — this test cannot pass on the collapsed state.
 */
import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { langOf, loadSeed, loginAs, L } from './helpers'

const __dirname = dirname(fileURLToPath(import.meta.url))
// E2E_SHOTS_DIR lets a re-shoot land beside (never over) the
// original evidence set.
const SHOTS = process.env.E2E_SHOTS_DIR
  ?? join(__dirname, '..', '..', '..', 'phase35-dec16', 'batchF-wave2b-checks')

async function ratios(page: Page, selector: string) {
  return page.evaluate((sel) => [...document.querySelectorAll(sel)]
    .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 })
    .map(el => {
      const r = el.getBoundingClientRect()
      const parent = el.parentElement?.getBoundingClientRect()
      return { w: r.width, h: r.height, ratio: parent && parent.width ? r.width / parent.width : 1,
        label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40) }
    }), selector)
}

test('W2.10 width regression: inputs/buttons/chips/skeleton/day/avatar not collapsed', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  if (lang === 'en') await page.addInitScript(() => localStorage.setItem('bb-lang', 'en'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  // Form inputs >= 90% of container (old bug: 10% -> ratio 0.10 FAIL)
  for (const r of await ratios(page, 'form input.input')) {
    expect(r.ratio, `login input ${r.label} ratio ${r.ratio}`).toBeGreaterThanOrEqual(0.9)
    expect(r.w).toBeGreaterThan(200)
  }
  for (const r of await ratios(page, 'form button.btn')) {
    expect(r.ratio, `login button ratio ${r.ratio}`).toBeGreaterThanOrEqual(0.5)
  }
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  // Chips + avatar discs on home/students
  await page.goto('/students')
  await page.locator('.row-card').first().waitFor()
  await page.waitForTimeout(1000) // enter scale settled before measuring
  for (const r of await ratios(page, '.chip')) expect(r.w, `chip ${r.label}`).toBeGreaterThanOrEqual(48)
  for (const r of await ratios(page, '.row-card .avatar')) {
    expect(r.w, 'row avatar width').toBeGreaterThanOrEqual(48)
    expect(Math.abs(r.w - r.h)).toBeLessThanOrEqual(2)
  }
  for (const r of await ratios(page, '.avatar')) {
    expect(r.w, 'avatar not collapsed').toBeGreaterThanOrEqual(32)
    expect(Math.abs(r.w - r.h)).toBeLessThanOrEqual(2)
  }
  for (const r of await ratios(page, '.avatar img')) expect(r.w).toBeGreaterThanOrEqual(40)
  // Skeleton widths: delay the students list, skeleton must span container
  await page.route('**/api/v1/students?*', async route => {
    await new Promise(res => setTimeout(res, 4000))
    await route.continue()
  })
  await page.goto('/students')
  const skel = page.locator('.page-skeleton .skel').first()
  await skel.waitFor()
  // Atomic ratio poll: enter animation may start at scale 0, and
  // the delayed response unmounts the skeleton — measure ratio in
  // one evaluate, retry until settled (delay is 4s).
  await expect.poll(async () => skel.evaluate(el => {
    const r = el.getBoundingClientRect()
    const box = el.closest('.page-skeleton')?.getBoundingClientRect()
    const denom = box && box.width > 0 ? box.width : innerWidth
    return r.width / denom
  }).catch(() => 0), { timeout: 3500 }).toBeGreaterThanOrEqual(0.9)
  await page.unroute('**/api/v1/students?*')
  // Day-strip days on calendar
  await page.goto('/calendar')
  await page.locator('.day').first().waitFor()
  await page.waitForTimeout(1000)
  for (const r of await ratios(page, '.day')) {
    expect(r.w, 'day width').toBeGreaterThanOrEqual(48)
    expect(r.h, 'day height').toBeGreaterThanOrEqual(48)
  }
})

test('W2.4 tap audit: every visible interactive target >= 48px', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  const violations: string[] = []
  let audited = 0
  for (const path of ['/', '/students', '/calendar', '/exams/editor']) {
    await page.goto(path)
    await page.waitForTimeout(2400) // enter animations settled
    const found = await page.evaluate(() => {
      const els = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"]')]
      return els.filter(el => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
          && !el.classList.contains('sr-only') // skip link: expands on focus
          && !(el as HTMLInputElement).disabled
      }).map(el => {
        const r = el.getBoundingClientRect()
        const type = (el as HTMLInputElement).type
        // Checkbox/radio: the wrapping label is the tap target.
        const label = (type === 'checkbox' || type === 'radio') ? el.closest('label') : null
        const lr = label?.getBoundingClientRect()
        return { w: lr ? lr.width : r.width, h: lr ? lr.height : r.height,
          label: (el.getAttribute('aria-label') || el.textContent || type || el.tagName).trim().slice(0, 40) }
      })
    })
    audited += found.length
    for (const f of found)
      if (f.h < 47.5 || f.w < 47.5) violations.push(`${path} "${f.label}" ${Math.round(f.w)}x${Math.round(f.h)}`)
  }
  console.log(`tap audit: ${audited} targets, ${violations.length} violations`)
  expect(violations, violations.join('\n')).toEqual([])
  expect(audited).toBeGreaterThan(40)
})

test('W2.4 keyboard: login Enter, dialog Escape+trap, menu arrows', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  const t = L[lang]
  if (lang === 'en') await page.addInitScript(() => localStorage.setItem('bb-lang', 'en'))
  await page.setViewportSize({ width: 390, height: 844 })
  // Flow 1: keyboard-only login (Tab order + Enter submits)
  await page.goto('/login')
  await page.getByLabel(t.email, { exact: true }).focus()
  await page.keyboard.type(seed.roles.ORGANIZATION_OWNER.identifier)
  await page.keyboard.press('Tab')
  // Next tabbable may be password toggle or password; tab until password
  for (let i = 0; i < 4; i++) {
    const isPw = await page.evaluate(() =>
      (document.activeElement as HTMLInputElement)?.type === 'password')
    if (isPw) break
    await page.keyboard.press('Tab')
  }
  await page.keyboard.type(seed.roles.ORGANIZATION_OWNER.password)
  await page.keyboard.press('Enter')
  await page.waitForURL(url => !url.pathname.startsWith('/login'))
  // Flow 2: dialog focus trap + Escape closes
  await page.goto('/students')
  await page.locator('.row-card').first().waitFor()
  await page.locator('.btn-primary').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
  const inside = await page.evaluate(() =>
    document.querySelector('[role="dialog"]')?.contains(document.activeElement))
  expect(inside, 'focus trapped in dialog').toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  // Flow 3: overflow menu keyboard
  const menuBtn = page.locator('button[aria-haspopup="menu"]').first()
  await menuBtn.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  const refocused = await page.evaluate(() =>
    document.activeElement?.getAttribute('aria-haspopup') === 'menu')
  expect(refocused).toBe(true)
})

test('W2.5 rendered error kinds: network/server/validation/permission', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  const kinds: [string, (route: import('@playwright/test').Route) => Promise<void>][] = [
    ['server', r => r.fulfill({ status: 500, contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'internal_error', message_key: 'server.internal_error', message: 'boom' } }) })],
    ['permission', r => r.fulfill({ status: 403, contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'forbidden', message_key: 'auth.forbidden', message: 'no' } }) })],
    ['validation', r => r.fulfill({ status: 422, contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'validation_error', message_key: 'validation.failed', message: 'x',
        details: [{ field: 'title', code: 'missing' }] } }) })],
    ['network', r => r.abort('connectionrefused')],
  ]
  for (const [kind, handler] of kinds) {
    await page.route('**/api/v1/students?*', handler)
    await page.goto('/students')
    const alert = page.locator('[data-state="error"]')
    await expect(alert).toBeVisible()
    await expect(alert).toHaveAttribute('data-error-kind', kind)
    await expect(alert.getByRole('button')).toBeVisible() // specific fix action
    await page.unroute('**/api/v1/students?*')
  }
})

test('E1/E2 eye closure: fields visible, calendar day-scoped, dock clears content', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  // E1: every editor field has a non-transparent border and a
  // background different from the page background; title shows a
  // placeholder; total-marks value aligns to the label side.
  await page.goto('/exams/editor')
  await page.waitForTimeout(1600)
  const fields = await page.evaluate(() => {
    // Backdrop = first ancestor with a painted background: a field
    // inside a white card correctly uses the tinted surface, a
    // field on the tinted page correctly uses white — either way
    // bg must differ from what is actually behind it.
    const backdrop = (el: Element) => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const bg = getComputedStyle(n).backgroundColor
        if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) return bg
      }
      return getComputedStyle(document.body).backgroundColor
    }
    return [...document.querySelectorAll('input.input, select.input')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 })
      .map(el => { const cs = getComputedStyle(el)
        return { border: cs.borderTopColor, bg: cs.backgroundColor, bodyBg: backdrop(el),
          placeholder: (el as HTMLInputElement).placeholder ?? '',
          align: cs.textAlign, type: (el as HTMLInputElement).type } })
  })
  expect(fields.length).toBeGreaterThan(3)
  for (const f of fields) {
    expect(f.border, 'field border must not be transparent').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/)
    expect(f.bg, 'field bg must differ from its backdrop').not.toBe(f.bodyBg)
  }
  expect(fields.some(f => f.placeholder.length > 0), 'title placeholder visible').toBe(true)
  const marks = fields.find(f => f.type === 'number')
  expect(marks?.align, 'marks value aligns under its label').toBe(lang === 'ar' ? 'right' : 'start') // start == left in LTR
  // E2: empty copy is day-scoped (never the generic nothing-here),
  // and after scrolling to the end the last upcoming item sits
  // fully above the floating dock.
  await page.goto('/calendar')
  await page.waitForTimeout(1600)
  const bodyText = await page.evaluate(() => document.body.innerText)
  expect(bodyText).not.toContain(lang === 'ar' ? 'لا شيء هنا بعد' : 'Nothing here yet')
  const dockTop = await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight)
    return document.querySelector('.dock-wrap')?.getBoundingClientRect().top ?? innerHeight
  })
  await page.waitForTimeout(600)
  const lastBottom = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.timeline-item')]
    const last = items[items.length - 1]
    return last ? last.getBoundingClientRect().bottom : 0
  })
  if (lastBottom > 0)
    expect(lastBottom, 'last calendar item above dock at scroll end').toBeLessThanOrEqual(dockTop + 1)
})

test('W2.8 screenshots AR+EN clean names', async ({ page }, testInfo) => {
  // E3 note: payment.spec.ts records +100 EGP in EACH project
  // before this spec in a full run, so AR/EN home shots from a
  // full suite legitimately differ by 100 (100 vs 200 collected,
  // same 17,165 expected). Same-state shots = run this spec alone
  // on a fresh seed (both languages then show the same collected).
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  mkdirSync(SHOTS, { recursive: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  const shots: [string, string][] = [
    ['01-home-owner', '/'], ['02-students', '/students'],
    ['03-exam-editor', '/exams/editor'], ['04-calendar', '/calendar'],
    ['05-attendance', '/attendance'], ['06-subscription', '/subscription'],
  ]
  for (const [name, path] of shots) {
    await page.goto(path)
    await page.waitForTimeout(1600)
    await page.screenshot({ path: join(SHOTS, `${name}-${lang}.png`) })
  }
  // Parent home: fee row from real fee_status
  await page.evaluate(() => localStorage.clear())
  await loginAs(page, lang, seed.roles.PARENT.identifier, seed.roles.PARENT.password)
  await page.waitForTimeout(900)
  await page.screenshot({ path: join(SHOTS, `07-home-parent-${lang}.png`) })
})
