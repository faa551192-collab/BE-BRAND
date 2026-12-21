// Batch F Wave 2b: F5/F5b interactions, F7b error recovery,
// W2.7 parent fee row, W2.9 notes. Width/tap/keyboard flows are
// proven in e2e/wave2b.spec.ts (real layout), not jsdom.
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { ApiError, normalizeError } from '../lib/api'
import { classifyError, partialSaveMessage } from '../lib/errors'
import { OverflowMenu } from '../components/menu'
import { ErrorState } from '../components/states'
import { LangProvider } from '../lib/i18n'
import deepSrc from '../pages/deep.tsx?raw'
import examsSrc from '../pages/exams.tsx?raw'
import publicSrc from '../pages/public.tsx?raw'
import calendarSrc from '../pages/calendar.tsx?raw'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
const cssSrc = readFileSync('src/index.css', 'utf8') as string

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))

describe('W2.5 F7b five error types', () => {
  const cases: [unknown, string, string][] = [
    [new ApiError(0, 'network', 'x'), 'network', 'انقطع الاتصال'],
    [new ApiError(0, 'timeout', 'x'), 'timeout', 'استغرق الطلب'],
    [new ApiError(500, 'internal_error', 'x', undefined, 'server.internal_error'), 'server', 'خطأ في الخادم'],
    [new ApiError(422, 'validation_error', 'العنوان: مطلوب', undefined, 'validation.failed'), 'validation', 'راجع البيانات'],
    [new ApiError(403, 'forbidden', 'x', undefined, 'finance.forbidden'), 'permission', 'ليست لديك صلاحية'],
  ]
  it.each(cases)('%s -> specific kind/title/action', (err, kind, title) => {
    const rec = classifyError(err, 'ar')
    expect(rec.kind).toBe(kind)
    expect(rec.title).toContain(title)
    expect(rec.body.length).toBeGreaterThan(20) // what + why + next
    expect(rec.actionLabel.length).toBeGreaterThan(2)
    const en = classifyError(err, 'en')
    expect(en.title).not.toMatch(/[\u0600-\u06FF]/)
  })
  it('validation names the field; message_key preserved by normalizer', () => {
    const e = normalizeError(
      { error: { code: 'validation_error', message_key: 'validation.missing_field',
        message: 'x', details: [{ field: 'title', code: 'missing' }] } }, 422)
    expect(e.messageKey).toBe('validation.missing_field')
    expect(classifyError(e).body).toContain('العنوان')
  })
  it('partial save claims only what saved', () => {
    expect(partialSaveMessage(3, 2)).toContain('تم حفظ 3')
    expect(partialSaveMessage(3, 2)).toContain('تعذر حفظ 2')
    expect(partialSaveMessage(5, 0, 'en')).toContain('Saved 5')
  })
  it('ErrorState renders kind + specific fix button', () => {
    render(<LangProvider><ErrorState error={new ApiError(403, 'forbidden', 'x')} reload={vi.fn()}/></LangProvider>)
    expect(screen.getByRole('alert')).toHaveAttribute('data-error-kind', 'permission')
    expect(screen.getByRole('button', { name: 'العودة للرئيسية' })).toBeTruthy()
  })
})

describe('W2.4 overflow menu keyboard', () => {
  it('opens, arrows move, Escape closes and refocuses, Enter selects', () => {
    const onSelect = vi.fn()
    render(<LangProvider><OverflowMenu items={[
      { label: 'حفظ كمسودة', onSelect }, { label: 'نشر الآن', onSelect }]} /></LangProvider>)
    const btn = screen.getByRole('button', { name: 'إجراءات إضافية' })
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(2)
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(btn)
    fireEvent.click(btn)
    fireEvent.click(screen.getAllByRole('menuitem')[1])
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

describe('W2.4/W2.9 source contracts', () => {
  it('publish/schedule disabled with empty title + inline hint', () => {
    expect(deepSrc).toContain("status !== 'draft' && titleMissing")
    expect(deepSrc).toContain('exam-title-hint')
    expect(deepSrc).toContain('<OverflowMenu')
  })
  it('assistant grade entry hidden (backend 403 by role)', () => {
    expect(examsSrc).toContain("role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'TEACHER'")
    expect(examsSrc).toContain('setLimit(l => l + 50)') // roster pagination
  })
  it('whatsapp addon: no purchase handler, honest state', () => {
    expect(deepSrc).not.toContain('/addon/purchase')
    expect(deepSrc).toContain('أتمتة واتساب قيد التطوير')
  })
  it('invite copy clarifies student+enrollment, staff issues login', () => {
    expect(publicSrc).toContain('سيصدر المركز بيانات الدخول لاحقًا')
  })
})

describe('E1/E2 eye-review closure (Dec 17)', () => {
  it('E1: .input reads as a field (visible border + surface, not page bg)', () => {
    const input = cssSrc.match(/\.input \{[^}]+\}/)?.[0] ?? ''
    expect(input).not.toContain('border: 1.5px solid transparent')
    expect(input).toContain('background: var(--w-surface)')
    expect(cssSrc).toContain('html[dir="rtl"] .input[dir="ltr"]')
    expect(deepSrc).toContain("placeholder={tx('مثال: امتحان الوحدة الأولى')}")
  })
  it('E2: calendar empty copy is day-scoped, compact when upcoming exists', () => {
    expect(calendarSrc).toContain("emptyTitle='لا أحداث في هذا اليوم'")
    expect(calendarSrc).toContain('لا أحداث في هذا اليوم. الأحداث القادمة بالأسفل.')
    expect(calendarSrc).not.toContain("'لا شيء هنا بعد'")
  })
})
