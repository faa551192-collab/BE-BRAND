/**
 * Manual payment journey (Phase H5): a real owner opens Finance, opens
 * the seeded fee, and records a 100 EGP cash payment by hand — the
 * manual-payment path (no gateway involved). Runs in RTL (Arabic) and
 * LTR (English).
 */
import { test, expect } from '@playwright/test'
import { langOf, loginAsOwner, loadSeed, L } from './helpers'

test('owner records a manual cash payment on the seeded fee', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const t = L[lang]
  const seed = loadSeed()
  await loginAsOwner(page, lang)

  const sidebar = page.getByRole('navigation', { name: 'القائمة الرئيسية' })
  await sidebar.getByRole('link', { name: t.finance }).click()
  await page.getByRole('button', { name: t.feesTab }).click()

  // The fee row shows the seeded student's name; opening it shows the
  // payment dialog with the "record a new payment" form.
  await page.getByText(seed.studentNames[0]).first().click()
  await page.getByLabel(t.amount).fill('100')
  await page.getByRole('button', { name: t.recordPayment }).click()
  await expect(page.getByText(t.paymentDone)).toBeVisible()
})
