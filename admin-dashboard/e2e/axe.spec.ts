/**
 * axe checks in a REAL browser (Phase H5) — the same checker as the
 * Vitest axe tests, but here it runs against the rendered page in
 * Chromium, so color-contrast is measured for real too. Runs in RTL
 * (Arabic) and LTR (English).
 */
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { langOf, loginAsOwner, L } from './helpers'

test('login page has no serious or critical axe violations', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  if (lang === 'en') {
    await page.addInitScript(() => {
      window.localStorage.setItem('be-brand-lang', 'en')
    })
  }
  await page.goto('/login')
  await page.getByPlaceholder('name@example.com').waitFor()
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})

test('dashboard after login has no serious or critical axe violations', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  await loginAsOwner(page, lang)
  await expect(page.getByRole('link', { name: L[lang].reports })).toBeVisible()
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})
