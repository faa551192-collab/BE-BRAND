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
  const t = L[lang]
  const seed = loadSeed()
  await loginAsOwner(page, lang)

  const sidebar = page.getByRole('navigation', { name: t.mainMenu })
  await sidebar.getByRole('link', { name: t.attendance }).click()
  await page.getByRole('button', { name: t.recordTab }).click()

  // The seeded group is the only option (and the page auto-selects
  // it), but select explicitly by the seeded id: selectOption's
  // `label` is an exact match and the option reads
  // "E2E Group · prep1", so selecting by label 'E2E Group' retries
  // the full 30s and never matches.
  await page.getByLabel(t.group).selectOption(seed.groupId)
  for (const name of seed.studentNames) {
    await expect(page.getByText(name).first()).toBeVisible()
  }

  await page.getByRole('button', { name: t.saveSession }).click()
  await expect(page.getByText(t.sessionDone)).toBeVisible()
})
