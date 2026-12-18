import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { loginAsOwner } from './helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('mobile: dock never covers last content, fields do not overlap, SW caches no API', async ({ page }) => {
  await loginAsOwner(page, 'ar')
  await page.goto('/attendance')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const dock = page.getByLabel('التنقل السفلي')
  await expect(dock).toBeVisible()
  const dockBox = await dock.boundingBox()
  const main = page.locator('#main')
  const mainBox = await main.boundingBox()
  expect(dockBox).not.toBeNull(); expect(mainBox).not.toBeNull()
  // Main scroll content ends above the dock (clearance padding).
  const clearance = await main.evaluate(el =>
    parseFloat(getComputedStyle(el).paddingBottom))
  expect(clearance).toBeGreaterThan(100)

  await page.goto('/profile')
  const overlap = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.field-label')]
    return labels.some(label => {
      const input = label.parentElement?.querySelector('input')
      if (!input) return false
      const a = label.getBoundingClientRect(), b = input.getBoundingClientRect()
      return a.bottom > b.top + 1 && a.top < b.bottom - 1
    })
  })
  expect(overlap).toBe(false)
  await expect(page.getByText(/Choose File|No file chosen/)).toHaveCount(0)

  const apiCached = await page.evaluate(async () => {
    const keys = await caches.keys()
    for (const key of keys) {
      const cache = await caches.open(key)
      const reqs = await cache.keys()
      if (reqs.some(r => new URL(r.url).pathname.includes('/api/'))) return true
    }
    return false
  })
  expect(apiCached).toBe(false)

  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter(v => v.impact === 'critical')
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
})
