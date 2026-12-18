/**
 * Attendance journey (Phase H5): a real teacher opens the Attendance
 * page, picks the seeded group, and saves a session — the default mark
 * is "present", so saving records both seeded students. Runs in RTL
 * (Arabic) and LTR (English).
 */
import { test, expect } from '@playwright/test'
import { langOf, loginAsOwner, loadSeed, L } from './helpers'

test('teacher records a session for the seeded group', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  // Wave 2A: attendance body is localized (tx + strings-en); the LTR
  // journey runs for real — the Wave 1 EN skip is retired.
  const t = L[lang]
  const seed = loadSeed()
  await loginAsOwner(page, lang)

  const sidebar = page.getByRole('navigation', { name: t.mainMenu })
  await sidebar.getByRole('link', { name: t.attendance }).click()

  // The seeded group is the only option (and the page auto-selects
  // it), but select explicitly by the seeded id: selectOption's
  // `label` is an exact match and the option reads
  // group label retries
  // the full 30s and never matches.
  await page.getByLabel(t.group).selectOption(seed.groupId)
  for (const name of [...seed.studentNames, 'يوسف أحمد']) {
    await expect(page.getByText(name).first()).toBeVisible()
  }

  // No default mark: each student starts unrecorded, tap Present.
  // The RTL project already saved this session on the shared seed, so
  // in LTR the marks arrive pressed — tapping again would toggle off.
  const presentButtons = page.getByRole('button', { name: t.present, exact: true })
  await expect(presentButtons).toHaveCount(3)
  for (let i = 0; i < 3; i++) {
    const btn = presentButtons.nth(i)
    if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click()
  }
  await page.getByRole('button', { name: t.saveSession }).click()
  await expect(page.getByText(t.sessionDone)).toBeVisible()
})
