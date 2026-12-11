/**
 * Phase 21 Priority 1: Arabic-Indic phone digits.
 * Phones typed on an Arabic keyboard (٠١٢٣٤٥٦٧٨٩ / ۰۱۲۳۴۵۶۷۸۹)
 * must pass validation and be stored as ASCII digits.
 */
import { describe, expect, it } from 'vitest'
import {
  EMPTY_STUDENT_FORM,
  normalizePhoneDigits,
  studentFormToPayload,
  studentSchema,
} from '../lib/studentForm'

describe('normalizePhoneDigits', () => {
  it('maps Arabic-Indic digits to ASCII', () => {
    expect(normalizePhoneDigits('٠١١٢٣٤٥٦٧٨٩')).toBe('01123456789')
  })

  it('maps Eastern Arabic-Indic / Persian digits to ASCII', () => {
    expect(normalizePhoneDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789')
  })

  it('normalizes mixed Arabic-Indic, Eastern and ASCII digits', () => {
    expect(normalizePhoneDigits('٠1۲3٤5')).toBe('012345')
  })

  it('leaves ASCII digits, +, spaces and - untouched', () => {
    expect(normalizePhoneDigits('+20 111 234-5678')).toBe('+20 111 234-5678')
  })

  it('leaves letters untouched (validation still rejects them)', () => {
    expect(normalizePhoneDigits('abc٠١٢')).toBe('abc012')
  })
})

describe('studentSchema phone rule', () => {
  const base = { ...EMPTY_STUDENT_FORM, full_name: 'Sara' }

  it('accepts an Arabic-Indic phone and normalizes it', () => {
    const parsed = studentSchema.safeParse({ ...base, phone: '٠١١٢٣٤٥٦٧٨٩' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.phone).toBe('01123456789')
  })

  it('accepts an Eastern Arabic-Indic parent phone and normalizes it', () => {
    const parsed = studentSchema.safeParse({ ...base, parent_phone: '۰۱۲۳۴۵۶۷۸۹' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.parent_phone).toBe('0123456789')
  })

  it('still rejects invalid characters after normalization', () => {
    const parsed = studentSchema.safeParse({ ...base, phone: '٠١١abc٢٣٤' })
    expect(parsed.success).toBe(false)
  })

  it('still applies the 7–15 length rule after normalization', () => {
    // 6 digits: too short even though the raw string is valid-looking.
    expect(studentSchema.safeParse({ ...base, phone: '٠١٢٣٤٥' }).success).toBe(false)
    // 16 digits: too long.
    expect(
      studentSchema.safeParse({ ...base, phone: '٠١٢٣٤٥٦٧٨٩٠١٢٣٤٥٦' }).success,
    ).toBe(false)
    // 7 digits: the minimum passes.
    expect(studentSchema.safeParse({ ...base, phone: '٠١٢٣٤٥٦' }).success).toBe(true)
  })

  it('still accepts an empty phone', () => {
    const parsed = studentSchema.safeParse({ ...base, phone: '' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.phone).toBe('')
  })
})

describe('studentFormToPayload', () => {
  it('normalizes phones as a safety net even without schema parsing', () => {
    const payload = studentFormToPayload({
      ...EMPTY_STUDENT_FORM,
      full_name: 'Omar',
      phone: '٠١١٢٣٤٥٦٧٨٩',
      parent_phone: '۰۱۲۳۴۵۶۷۸۹',
    })
    expect(payload.phone).toBe('01123456789')
    expect(payload.parent_phone).toBe('0123456789')
  })

  it('still maps empty phones to null', () => {
    const payload = studentFormToPayload({ ...EMPTY_STUDENT_FORM, full_name: 'Omar' })
    expect(payload.phone).toBeNull()
    expect(payload.parent_phone).toBeNull()
  })
})
