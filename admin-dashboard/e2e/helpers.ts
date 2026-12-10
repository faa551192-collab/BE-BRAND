/**
 * Shared helpers for the Playwright journeys (Phase H5).
 *
 * The same spec runs in both projects: `chromium-rtl` (Arabic) and
 * `chromium-ltr` (English). Labels come from this table so one test
 * body covers both directions; the LTR run sets `be-brand-lang=en`
 * before the app loads, which flips `dir` to `ltr`.
 *
 * Honest note: Phase H5 recorded these page-internal labels as
 * hardcoded Arabic (the H2 gap). Phase 17 Step 9 (localization)
 * translated them since — the table below now carries the real
 * English strings, verified against src/lib/i18n.tsx and the LTR
 * run's page snapshots. If a string below ever goes stale again,
 * the LTR run fails on the missing name and the snapshot shows the
 * real one.
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'

const __dirname = dirname(fileURLToPath(import.meta.url))

export interface Seed {
  apiUrl: string
  email: string
  password: string
  orgId: string
  groupId: string
  studentNames: string[]
  feeId: string
}

export function loadSeed(): Seed {
  return JSON.parse(readFileSync(join(__dirname, '.seed.json'), 'utf8')) as Seed
}

export type Lang = 'ar' | 'en'

export const L: Record<Lang, Record<string, string>> = {
  ar: {
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    loginButton: 'دخول',
    reports: 'التقارير',
    mainMenu: 'القائمة الرئيسية',
    attendance: 'الحضور',
    finance: 'المالية',
    recordTab: 'تسجيل جلسة',
    group: 'المجموعة',
    saveSession: 'حفظ حضور الجلسة',
    feesTab: 'الرسوم',
    amount: 'المبلغ (جنيه)',
    recordPayment: 'تسجيل الدفعة',
    paymentDone: 'تم تسجيل الدفعة',
    sessionDone: 'تم تسجيل حضور 2 طالب',
    englishToggle: 'English',
  },
  en: {
    email: 'Email',
    password: 'Password',
    loginButton: 'Sign in',
    reports: 'Reports',
    mainMenu: 'Main menu',
    attendance: 'Attendance',
    finance: 'Finance',
    // Translated in Phase 17 Step 9 — real English strings now.
    recordTab: 'Record session',
    group: 'Group',
    saveSession: 'Save session attendance',
    feesTab: 'Fees',
    amount: 'Amount (EGP)',
    recordPayment: 'Record payment',
    paymentDone: 'Payment recorded',
    sessionDone: 'Recorded attendance for 2 students',
    englishToggle: 'English',
  },
}

/** Language of the current project run (by project name). */
export function langOf(projectName: string): Lang {
  return projectName === 'chromium-ltr' ? 'en' : 'ar'
}

/** Sign in as the seeded owner; lands on the dashboard. */
export async function loginAsOwner(page: Page, lang: Lang): Promise<void> {
  const seed = loadSeed()
  const t = L[lang]
  if (lang === 'en') {
    await page.addInitScript(() => {
      window.localStorage.setItem('be-brand-lang', 'en')
    })
  }
  await page.goto('/login')
  await page.getByPlaceholder('name@example.com').fill(seed.email)
  await page.getByLabel(t.password, { exact: true }).fill(seed.password)
  await page.getByRole('button', { name: t.loginButton }).click()
  await page.getByRole('link', { name: t.reports }).waitFor()
}
