/**
 * Manual payment journey (Phase H5, rewritten Wave 2A): a real owner
 * opens Finance, opens the seeded fee row, and records a 100 EGP cash
 * payment by hand — the manual-payment path (no gateway involved).
 * The finance detail gained the record-payment form in Wave 2A
 * (POST /fees/{id}/payments); before that the screen was read-only
 * and this journey was honestly skipped. Runs RTL (Arabic) and LTR
 * (English) — finance body is localized.
 */
import { test, expect } from '@playwright/test'
import { langOf, loginAsOwner, loadSeed, L } from './helpers'

test('owner records a manual cash payment on the seeded fee', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const t = L[lang]
  const seed = loadSeed()
  await loginAsOwner(page, lang)

  const sidebar = page.getByRole('navigation', { name: t.mainMenu })
  await sidebar.getByRole('link', { name: t.finance }).click()

  // Open the seeded fee row (500 EGP on Student One) — row click opens
  // the detail dialog with the record-payment form.
  await page
    .getByRole('row')
    .filter({ hasText: seed.studentNames[0] })
    .getByRole('button', { name: t.view, exact: true })
    .click()
  await page.getByLabel(t.amountEgp).fill('100')
  await page.getByRole('button', { name: t.recordPayment }).click()
  await expect(page.getByText(t.paymentDone)).toBeVisible()
})
