/**
 * Auth journey (Phase H5): a real user signs in through the real login
 * page against the real backend. Runs in RTL (Arabic) and LTR (English).
 */
import { test, expect } from '@playwright/test'
import { langOf, loginAsOwner, loadSeed, L } from './helpers'

test('wrong password stays on the login page with an error', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const t = L[lang]
  const seed = loadSeed()
  if (lang === 'en') {
    await page.addInitScript(() => {
      window.localStorage.setItem('be-brand-lang', 'en')
    })
  }
  await page.goto('/login')
  await page.getByPlaceholder('name@example.com').fill(seed.email)
  await page.getByLabel(t.password, { exact: true }).fill('WrongPass123!')
  await page.getByRole('button', { name: t.loginButton }).click()
  await expect(page.getByText('Invalid email or password.')).toBeVisible()
  expect(page.url()).toContain('/login')
})

test('owner signs in and lands on the dashboard', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  await loginAsOwner(page, lang)
  await expect(page.getByRole('link', { name: L[lang].reports })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    lang === 'en' ? 'ltr' : 'rtl',
  )
})

test('language toggle flips the document direction', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  await loginAsOwner(page, lang)
  // The header toggle always shows the OTHER language's name.
  const toggleName = lang === 'en' ? 'العربية' : 'English'
  await page.getByRole('button', { name: toggleName }).click()
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    lang === 'en' ? 'rtl' : 'ltr',
  )
})
