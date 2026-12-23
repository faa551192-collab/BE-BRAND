/**
 * Shared helpers for the Playwright journeys (Phase H5).
 *
 * The same spec runs in both projects: `chromium-rtl` (Arabic) and
 * `chromium-ltr` (English). Labels come from this table so one test
 * body covers both directions; the LTR run sets `bb-lang=en`
 * before the app loads, which flips `dir` to `ltr`.
 *
 * Fix Round 3.1: labels re-verified against the current UI
 * (src/lib/i18n.tsx + shell/home/login). The login identifier field
 * is phone-or-email with a real <label> (no placeholder); shell,
 * role homes and login render real English under bb-lang=en.
 * Wave 2A: deeper screens (attendance/finance/students/…) render
 * real English too (tx() + lazy strings-en), so every journey runs
 * in both projects — no language skips remain.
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
  roles: Record<string, { identifier: string; password: string }>
}

export function loadSeed(): Seed {
  return JSON.parse(readFileSync(join(__dirname, '.seed.json'), 'utf8')) as Seed
}

export type Lang = 'ar' | 'en'

export const L: Record<Lang, Record<string, string>> = {
  ar: {
    email: 'رقم الهاتف أو البريد',
    password: 'كلمة المرور',
    loginButton: 'تسجيل الدخول',
    reports: 'التقارير',
    mainMenu: 'القائمة الرئيسية',
    attendance: 'الحضور',
    finance: 'المالية',
    group: 'المجموعة',
    saveSession: 'حفظ الحضور',
    sessionDone: 'تم تسجيل حضور 3 طلاب',
    recordPayment: 'تسجيل دفعة',
    amountEgp: 'المبلغ بالجنيه',
    paymentDone: 'تم تسجيل الدفعة',
    financeDenied: 'لا تملك صلاحية هذه الصفحة',
    studentsTitle: 'قائمة الطلاب',
    present: 'حاضر',
    view: 'عرض',
    account: 'حسابي',
    // The account-sheet language chip shows the OTHER language.
    englishToggle: 'EN',
    credentialsError: 'بيانات الدخول غير صحيحة',
  },
  en: {
    email: 'Phone or email',
    password: 'Password',
    loginButton: 'Sign in',
    reports: 'Reports',
    mainMenu: 'Main menu',
    attendance: 'Attendance',
    finance: 'Finance',
    group: 'Group',
    saveSession: 'Save attendance',
    sessionDone: 'Attendance recorded for 3 students',
    recordPayment: 'Record payment',
    amountEgp: 'Amount (EGP)',
    paymentDone: 'Payment recorded',
    financeDenied: 'You do not have access to this page',
    studentsTitle: 'Students list',
    present: 'Present',
    view: 'View',
    account: 'My account',
    englishToggle: 'عربي',
    credentialsError: 'Incorrect sign-in details',
  },
}

/** Language of the current project run (by project name). */
export function langOf(projectName: string): Lang {
  return projectName === 'chromium-ltr' ? 'en' : 'ar'
}

/** Sign in with any seeded identifier; lands on the role home. */
export async function loginAs(
  page: Page,
  lang: Lang,
  identifier: string,
  password: string,
): Promise<void> {
  const t = L[lang]
  if (lang === 'en') {
    await page.addInitScript(() => {
      window.localStorage.setItem('bb-lang', 'en')
    })
  }
  await page.goto('/login')
  await page.getByLabel(t.email, { exact: true }).fill(identifier)
  await page.getByLabel(t.password, { exact: true }).fill(password)
  await page.getByRole('button', { name: t.loginButton }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
}

/** Sign in as the seeded owner; lands on the dashboard. */
export async function loginAsOwner(page: Page, lang: Lang): Promise<void> {
  const seed = loadSeed()
  await loginAs(page, lang, seed.email, seed.password)
  // Home heading, not the reports link: on mobile the sidebar (and
  // its exact 'Reports' link) is hidden behind the dock.
  await page
    .getByRole('heading', { name: HOME_TITLE[lang].ORGANIZATION_OWNER })
    .waitFor()
}

/** Role-home heading per role (home.tsx title logic + i18n dict). */
export const HOME_TITLE: Record<Lang, Record<string, string>> = {
  ar: {
    SUPER_ADMIN: 'إدارة المركز',
    ORGANIZATION_OWNER: 'مالية الشهر',
    ADMIN: 'إدارة المركز',
    TEACHER: 'حصص اليوم',
    ASSISTANT: 'مهامي اليوم',
    STUDENT: 'رحلة التعلم',
    PARENT: 'متابعة الأبناء',
  },
  en: {
    SUPER_ADMIN: 'Centre management',
    ORGANIZATION_OWNER: "This month's finance",
    ADMIN: 'Centre management',
    TEACHER: "Today's sessions",
    ASSISTANT: 'My tasks today',
    STUDENT: 'Learning journey',
    PARENT: "Children's progress",
  },
}

/** Wait until entrance motion settles before measuring contrast/size:
 *  mid-animation opacity/scale reads as false contrast failure and
 *  47px instead of the 48px token (CI run #1). */
export async function settleMotion(page: import('@playwright/test').Page) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.evaluate(async () => {
    // Alexandria/Outfit swap changes text metrics; measure with the
    // real fonts, not the fallback (E2E #9 flaky contrast).
    await document.fonts.ready.catch(() => {})
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      const running = document.getAnimations().filter(
        a => a.playState === 'running')
      // The Motion library animates via rAF, not WAAPI, so
      // getAnimations() misses the shell entrance fade
      // (opacity 0 -> 1 on <main>); axe mid-fade reads diluted
      // contrast. Wait for full opacity on the page landmarks.
      const faded = [...document.querySelectorAll('main, nav, header')]
        .some(el => parseFloat(getComputedStyle(el).opacity) < 0.99)
      if (!running.length && !faded) break
      await Promise.race([
        Promise.allSettled(running.map(a => a.finished)),
        new Promise(r => setTimeout(r, 100)),
      ])
    }
  })
}
