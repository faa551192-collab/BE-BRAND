/**
 * Batch F Wave 2c: W2.11 audit after fee edit, W2.12 collection +
 * receipt PDF download + arrears, W2.13 sticky-bar scroll-margin,
 * W2.8 final screenshots AR+EN clean names. Runs both projects.
 */
import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { langOf, loadSeed, loginAs, type Seed } from './helpers'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SHOTS = process.env.E2E_SHOTS_DIR
  ?? join(__dirname, '..', '..', '..', 'phase35-dec16', 'batchF-wave2c-checks')

async function apiCall(page: Page, seed: Seed, method: string,
  path: string, body?: unknown) {
  return page.evaluate(async ({ apiUrl, method, path, body }) => {
    const csrfRes = await fetch(`${apiUrl}/auth/csrf`,
      { credentials: 'include' })
    const csrf = (await csrfRes.json()).csrf_token as string
    const res = await fetch(`${apiUrl}${path}`, {
      method, credentials: 'include',
      headers: { 'Content-Type': 'application/json',
        'X-CSRF-Token': csrf },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  }, { apiUrl: seed.apiUrl, method, path, body })
}

test('W2.11+W2.12 audit, collection, receipt PDF, arrears',
  async ({ page }, testInfo) => {
    const lang = langOf(testInfo.project.name)
    const seed = loadSeed()
    await page.setViewportSize({ width: 390, height: 844 })
    await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier,
      seed.roles.ORGANIZATION_OWNER.password)
    const qs = `?organization_id=${seed.orgId}`
    const fee = await apiCall(page, seed, 'GET',
      `/fees/${seed.feeId}${qs}`)
    expect(fee.status).toBe(200)
    const newAmount = (fee.json.amount as number) + 2000
    const edited = await apiCall(page, seed, 'PATCH',
      `/fees/${seed.feeId}${qs}`, { amount: newAmount })
    expect(edited.status).toBe(200)
    const paid = await apiCall(page, seed, 'POST',
      `/fees/${seed.feeId}/payments${qs}`,
      { amount: 10000, method: 'cash', currency: null })
    expect(paid.status).toBe(201)

    await page.goto('/audit-logs')
    await expect(page.getByText(
      lang === 'en' ? 'Invoice edited' : 'تعديل فاتورة').first())
      .toBeVisible()
    await expect(page.getByText(
      lang === 'en' ? 'Payment recorded' : 'تسجيل دفعة').first())
      .toBeVisible()

    await page.goto('/collection')
    await expect(page.getByText(seed.studentNames[0]).first())
      .toBeVisible()
    await page.getByRole('button',
      { name: lang === 'en' ? 'Receipt' : 'الإيصال' }).first().click()
    await expect(page.getByTestId('receipt')).toBeVisible()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {
      name: lang === 'en' ? 'Download receipt PDF' : 'تنزيل الإيصال PDF',
    }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^receipt-.*\.pdf$/)
    const path = await download.path()
    expect(path).toBeTruthy()
    await page.keyboard.press('Escape')

    await page.getByRole('button',
      { name: lang === 'en' ? 'Arrears' : 'المتأخرات' }).click()
    await expect(page.locator('.row-card .status').first()).toBeVisible()
  })

test('W2.13 sticky bar: fields carry scroll-margin, label visible',
  async ({ page }, testInfo) => {
    const lang = langOf(testInfo.project.name)
    const seed = loadSeed()
    await page.setViewportSize({ width: 390, height: 844 })
    await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier,
      seed.roles.ORGANIZATION_OWNER.password)
    await page.goto('/exams/editor')
    await page.waitForTimeout(1200)
    const margins = await page.evaluate(() =>
      [...document.querySelectorAll('input, select, textarea')]
        .filter(el => (el as HTMLElement).offsetParent !== null)
        .map(el => parseFloat(getComputedStyle(el).scrollMarginTop)))
    expect(margins.length).toBeGreaterThan(0)
    for (const m of margins) expect(m).toBeGreaterThan(48)
    // Group field label must not sit under the sticky action bar
    // after scrolling it into view.
    const groupSelect = page.locator('select').last()
    await groupSelect.scrollIntoViewIfNeeded()
    await page.waitForTimeout(600)
    const boxes = await page.evaluate(() => {
      const bar = document.querySelector('.sticky-above-dock')
      const selects = [...document.querySelectorAll('select')]
      const sel = selects[selects.length - 1]
      const label = sel?.closest('label')
      return {
        barTop: bar?.getBoundingClientRect().top ?? innerHeight,
        labelBottom: label?.getBoundingClientRect().bottom ?? 0,
      }
    })
    expect(boxes.labelBottom).toBeLessThanOrEqual(boxes.barTop + 1)
  })

test('W2.8 final screenshots AR+EN clean names',
  async ({ page }, testInfo) => {
    const lang = langOf(testInfo.project.name)
    const seed = loadSeed()
    mkdirSync(SHOTS, { recursive: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await loginAs(page, lang, seed.roles.ORGANIZATION_OWNER.identifier,
      seed.roles.ORGANIZATION_OWNER.password)
    const shots: [string, string][] = [
      ['01-home-owner', '/'], ['02-students', '/students'],
      ['03-exam-editor', '/exams/editor'], ['04-calendar', '/calendar'],
      ['05-attendance', '/attendance'], ['06-subscription', '/subscription'],
      ['08-audit-logs', '/audit-logs'], ['09-collection', '/collection'],
    ]
    for (const [name, path] of shots) {
      await page.goto(path)
      await page.waitForTimeout(1600)
      const overflow = await page.evaluate(() => {
        const wide = [...document.querySelectorAll('*')]
          .map(el => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.right > innerWidth + 1 && r.width > 0)
          .slice(0, 5)
          .map(({ el, r }) => `${el.tagName}.${el.className} right=${Math.round(r.right)} w=${Math.round(r.width)}`)
        return { by: document.documentElement.scrollWidth - innerWidth, wide }
      })
      if (name.includes('audit') || name.includes('collection'))
        expect(overflow.wide, `${name} wide elements`).toEqual([])
      expect(overflow.by, `${name} horizontal overflow`).toBeLessThanOrEqual(1)
      await page.screenshot({ path: join(SHOTS, `${name}-${lang}.png`) })
    }
    // Arrears tab + receipt dialog
    await page.goto('/collection')
    await page.waitForTimeout(1200)
    await page.getByRole('button',
      { name: lang === 'en' ? 'Arrears' : 'المتأخرات' }).click()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: join(SHOTS, `10-arrears-${lang}.png`) })
    await page.getByRole('button',
      { name: lang === 'en' ? 'Payments' : 'الدفعات' }).click()
    await page.waitForTimeout(1200)
    const receiptBtn = page.getByRole('button',
      { name: lang === 'en' ? 'Receipt' : 'الإيصال' }).first()
    if (await receiptBtn.count()) {
      await receiptBtn.click()
      await page.waitForTimeout(900)
      await page.screenshot({ path: join(SHOTS, `11-receipt-${lang}.png`) })
      await page.keyboard.press('Escape')
    }
    await page.evaluate(() => localStorage.clear())
    await loginAs(page, lang, seed.roles.PARENT.identifier,
      seed.roles.PARENT.password)
    await page.waitForTimeout(900)
    await page.screenshot({ path: join(SHOTS, `07-home-parent-${lang}.png`) })
  })
