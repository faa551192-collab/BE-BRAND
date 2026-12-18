/**
 * Seven-role journeys (Wave 2A): every seeded role signs in through
 * the real login, lands on its own home heading, and finance obeys
 * the privacy rule — only ORGANIZATION_OWNER opens /finance; staff
 * (ADMIN/TEACHER/ASSISTANT) and SUPER_ADMIN are denied and never see
 * the distinctive fee amounts; STUDENT/PARENT see their own 7,777
 * but not the unrelated 8,888. Runs RTL (Arabic) and LTR (English).
 * Seed: global.setup.ts (members via API + link_demo_accounts).
 */
import { test, expect } from '@playwright/test'
import { langOf, loadSeed, loginAs, L, HOME_TITLE } from './helpers'

const ROLES = [
  'SUPER_ADMIN',
  'ORGANIZATION_OWNER',
  'ADMIN',
  'TEACHER',
  'ASSISTANT',
  'STUDENT',
  'PARENT',
] as const

for (const role of ROLES) {
  test(`${role} signs in and lands on its home`, async ({ page }, testInfo) => {
    const lang = langOf(testInfo.project.name)
    const seed = loadSeed()
    const cred = seed.roles[role]
    await loginAs(page, lang, cred.identifier, cred.password)
    await expect(
      page.getByRole('heading', { name: HOME_TITLE[lang][role] }),
    ).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      lang === 'en' ? 'ltr' : 'rtl',
    )
  })
}

test('non-owner finance: denied for staff/super, own-only for student/parent', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const t = L[lang]
  const seed = loadSeed()

  for (const role of ['SUPER_ADMIN', 'ADMIN', 'TEACHER', 'ASSISTANT'] as const) {
    const cred = seed.roles[role]
    await loginAs(page, lang, cred.identifier, cred.password)
    await page.goto('/finance')
    await expect(page.getByText(t.financeDenied)).toBeVisible()
    const body = await page.locator('body').innerText()
    expect(body).not.toContain('7,777')
    expect(body).not.toContain('8,888')
    await page.context().clearCookies()
  }

  // Owner sees every fee, including both distinctive amounts.
  await loginAsOwnerFinance(page, lang, seed)
  await expect(page.getByText(/7,777/).first()).toBeVisible()
  await expect(page.getByText(/8,888/).first()).toBeVisible()
})

async function loginAsOwnerFinance(
  page: import('@playwright/test').Page,
  lang: 'ar' | 'en',
  seed: ReturnType<typeof loadSeed>,
): Promise<void> {
  await loginAs(page, lang, seed.email, seed.password)
  await page.goto('/finance')
}

test('student and parent see only their own fee amount on home', async ({ page }, testInfo) => {
  const lang = langOf(testInfo.project.name)
  const seed = loadSeed()
  for (const role of ['STUDENT', 'PARENT'] as const) {
    const cred = seed.roles[role]
    await loginAs(page, lang, cred.identifier, cred.password)
    await expect(page.getByText(/7,777/).first()).toBeVisible()
    const body = await page.locator('body').innerText()
    expect(body).not.toContain('8,888')
    await page.context().clearCookies()
  }
})
