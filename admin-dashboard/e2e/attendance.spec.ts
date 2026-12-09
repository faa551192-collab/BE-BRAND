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

  const sidebar = page.getByRole('navigation', { name: 'القائمة الرئيسية' })
  await sidebar.getByRole('link', { name: t.attendance }).click()
  await page.getByRole('button', { name: t.recordTab }).click()

  // The seeded group is the only option; pick it by its label.
  await page.getByLabel(t.group).selectOption({ label: /E2E Group/ })
  for (const name of seed.studentNames) {
    await expect(page.getByText(name).first()).toBeVisible()
  }

  await page.getByRole('button', { name: t.saveSession }).click()
  await expect(page.getByText(t.sessionDone)).toBeVisible()
})
