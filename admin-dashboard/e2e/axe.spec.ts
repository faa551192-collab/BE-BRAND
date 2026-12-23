/**
 * axe checks in a REAL browser (Phase H5) — the same checker as the
 * Vitest axe tests, but here it runs against the rendered page in
 * Chromium, so color-contrast is measured for real too. Runs in RTL
 * (Arabic) and LTR (English).
 */
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { langOf, loadSeed, loginAs, loginAsOwner, settleMotion, L } from './helpers'

test('login page has no serious or critical axe violations', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  if (lang === 'en') {
    await page.addInitScript(() => {
      window.localStorage.setItem('bb-lang', 'en')
    })
  }
  await page.goto('/login')
  await page.getByLabel(L[lang].email, { exact: true }).waitFor()
  await settleMotion(page)
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})

test('dashboard after login has no serious or critical axe violations', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  await loginAsOwner(page, lang)
  await expect(page.getByRole('link', { name: L[lang].reports, exact: true })).toBeVisible()
  await settleMotion(page)
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})

test('SUPER home: axe clean + tile icon contrast >= 3:1 (C4)', async ({ page }, testInfo) => {
  // axe color-contrast measures text, not SVG icon strokes; the icon
  // check below computes the real rendered contrast from computed
  // styles (icon colour vs badge background) in the browser.
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  const cred = seed.roles.SUPER_ADMIN
  await loginAs(page, lang, cred.identifier, cred.password)
  await page.locator('.icon-badge').first().waitFor()
  await settleMotion(page)
  const ratios = await page.evaluate(() => {
    const toRgb = (color: string): [number, number, number] => {
      // Computed styles may serialize as oklch(); rasterise via canvas.
      const cv = document.createElement('canvas'); cv.width = cv.height = 1
      const ctx = cv.getContext('2d')!
      ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0], d[1], d[2]]
    }
    const lum = (color: string) => {
      const [r, g, b] = toRgb(color)
        .map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    return [...document.querySelectorAll('.icon-badge')].map((el) => {
      const cs = getComputedStyle(el)
      const a = lum(cs.color); const b = lum(cs.backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
  })
  expect(ratios.length).toBeGreaterThan(0)
  for (const r of ratios) expect(r).toBeGreaterThanOrEqual(3)
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})
