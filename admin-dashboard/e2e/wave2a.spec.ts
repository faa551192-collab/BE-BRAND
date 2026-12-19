/**
 * Batch F Wave 2a (Dec 16 2026): W2.3 reduced-motion proof via
 * emulateMedia (animations instant, content visible — not CSS
 * presence alone), micro-interaction visible (press scale on a real
 * button + motion-token transition), W2.2 teaching empty state on a
 * real route (search with no match), W2.1 motion moments render with
 * per-world token accent (no blue-era hex in computed styles).
 * Runs in both projects (AR RTL + EN LTR).
 */
import { test, expect } from '@playwright/test'
import { langOf, loadSeed, loginAs, settleMotion } from './helpers'

test('reduced motion: animations instant, home fully visible', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  // Global kill-switch: every animation/transition duration collapses.
  const durations = await page.evaluate(() => {
    const els = [...document.querySelectorAll('main *, nav *, header *')].slice(0, 120)
    return els.map(el => {
      const cs = getComputedStyle(el)
      return { a: cs.animationDuration, t: cs.transitionDuration }
    })
  })
  for (const d of durations) {
    for (const v of [...d.a.split(','), ...d.t.split(',')]) {
      const ms = v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000
      expect(ms, `duration ${v} must be instant under reduced motion`).toBeLessThanOrEqual(1)
    }
  }
  // Content is not stuck invisible: main heading visible, opacity 1.
  const heading = page.locator('main h1').first()
  await expect(heading).toBeVisible()
  const opacity = await heading.evaluate(el => getComputedStyle(el).opacity)
  expect(Number(opacity)).toBe(1)
})

test('micro-interaction: press scale + motion-token transition on real button', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  await page.goto('/students')
  const add = page.locator('.btn-primary').first()
  await expect(add).toBeVisible()
  const transition = await add.evaluate(el => getComputedStyle(el).transitionDuration)
  expect(transition).toContain('0.15s') // --bb-dur-150 press token
  const box = await add.boundingBox()
  if (!box) throw new Error('add button has no box')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(220)
  const transform = await add.evaluate(el => getComputedStyle(el).transform)
  await page.mouse.up()
  // scale(0.97) matrix, or a motion-library transform — either way the
  // press visibly shrinks the button (never identity/none).
  expect(transform).not.toBe('none')
  const m = transform.match(/matrix\(([^)]+)\)/)
  if (m) expect(parseFloat(m[1].split(',')[0])).toBeLessThan(1)
})

test('empty state teaches on no-match search; motion accent is token, not blue hex', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier, seed.roles.ORGANIZATION_OWNER.password)
  await page.goto('/students')
  const search = page.locator('input[type="search"]').first()
  await expect(search).toBeVisible()
  await search.fill('zzzz-no-match-zzzz')
  const empty = page.locator('[data-state="empty"]')
  await expect(empty).toBeVisible()
  await expect(empty.locator('.empty-state-title')).toBeVisible()
  await expect(empty.locator('.empty-state-body')).toBeVisible()
  await settleMotion(page)
  const iconSize = await empty.locator('.empty-state-icon').evaluate(el => el.getBoundingClientRect().width)
  expect(Math.round(iconSize)).toBe(48) // --icon-empty-size token
  // W2.1: no element on the page computes to the blue-era hex colours.
  const blueHits = await page.evaluate(() => {
    const blue = ['rgb(29, 111, 242)', 'rgb(11, 79, 190)', 'rgb(227, 238, 254)']
    let hits = 0
    for (const el of [...document.querySelectorAll('body *')].slice(0, 600)) {
      const cs = getComputedStyle(el)
      if (blue.includes(cs.color) || blue.includes(cs.backgroundColor) || blue.includes(cs.borderTopColor)) hits++
    }
    return hits
  })
  expect(blueHits).toBe(0)
})
