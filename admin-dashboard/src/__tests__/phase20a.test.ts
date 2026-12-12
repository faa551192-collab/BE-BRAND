/**
 * Phase 20A helper tests — pure functions in lib/phase20a.ts:
 * schedule formatting, group-full check, photo URL resolution,
 * WhatsApp reminder text and receipt text (Arabic + English).
 *
 * The message templates live in i18n; the tests pass minimal
 * template records (same shape as `t`) instead of importing the
 * whole i18n module.
 */
import { describe, expect, it } from 'vitest'
import {
  buildReceiptText,
  buildReminderMessage,
  formatSchedules,
  isGroupFull,
  resolvePhotoUrl,
} from '../lib/phase20a'
import type { StringsSubset } from '../lib/i18n'

const T_AR: StringsSubset<'waReminderStart'|'waReminderDue'|'waReminderEnd'|'waReceiptTitle'|'waReceiptStudent'|'waReceiptFee'|'waReceiptTotal'|'waReceiptPaid'|'waReceiptRemaining'|'waReceiptIssued'> = {
  waReminderStart: 'السلام عليكم، تذكير من {org}: المتبقي على {student} {amount}',
  waReminderDue: ' (الاستحقاق {due})',
  waReminderEnd: '. برجاء السداد في أقرب وقت. شكرًا!',
  waReceiptTitle: 'إيصال دفع — {org}',
  waReceiptStudent: 'الطالب: {student}',
  waReceiptFee: 'الرسم: {desc}',
  waReceiptTotal: 'الإجمالي: {amount}',
  waReceiptPaid: 'المدفوع: {amount}',
  waReceiptRemaining: 'المتبقي: {amount}',
  waReceiptIssued: 'التاريخ: {date}',
}

const T_EN: typeof T_AR = {
  waReminderStart: 'Hello, this is a reminder from {org}: the remaining fees for {student} are {amount}',
  waReminderDue: ' (due {due})',
  waReminderEnd: '. Please pay at your earliest convenience. Thank you!',
  waReceiptTitle: 'Payment receipt — {org}',
  waReceiptStudent: 'Student: {student}',
  waReceiptFee: 'Fee: {desc}',
  waReceiptTotal: 'Total: {amount}',
  waReceiptPaid: 'Paid: {amount}',
  waReceiptRemaining: 'Remaining: {amount}',
  waReceiptIssued: 'Issued: {date}',
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

describe('formatSchedules', () => {
  it('returns null when there are no schedules', () => {
    expect(formatSchedules(undefined, WEEKDAYS)).toBeNull()
    expect(formatSchedules([], WEEKDAYS)).toBeNull()
  })

  it('formats one entry with weekday name and times', () => {
    expect(
      formatSchedules([{ weekday: 6, start_time: '16:00', end_time: '18:00' }], WEEKDAYS),
    ).toBe('Sat 16:00–18:00')
  })

  it('sorts by weekday and drops open-ended entries to time-only', () => {
    expect(
      formatSchedules(
        [
          { weekday: 2, start_time: '18:00', end_time: null },
          { weekday: 6, start_time: '16:00', end_time: '17:30' },
        ],
        WEEKDAYS,
      ),
    ).toBe('Tue 18:00 · Sat 16:00–17:30')
  })
})

describe('isGroupFull', () => {
  it('is false with no capacity', () => {
    expect(isGroupFull({ student_count: 999 })).toBe(false)
  })

  it('is true at capacity and false below it', () => {
    expect(isGroupFull({ student_count: 20, capacity: 20 })).toBe(true)
    expect(isGroupFull({ student_count: 19, capacity: 20 })).toBe(false)
    expect(isGroupFull({ student_count: 21, capacity: 20 })).toBe(true)
  })
})

describe('resolvePhotoUrl', () => {
  it('returns null for null/undefined', () => {
    expect(resolvePhotoUrl(null)).toBeNull()
    expect(resolvePhotoUrl(undefined)).toBeNull()
  })

  it('passes absolute URLs through unchanged', () => {
    expect(resolvePhotoUrl('https://example.com/p.jpg')).toBe('https://example.com/p.jpg')
  })

  it('resolves a relative photo path against the API base', () => {
    // Exact: the /api/v1 prefix must not be dropped (logo-bug class).
    expect(resolvePhotoUrl('/students/abc/photo')).toBe(
      'http://localhost:8000/api/v1/students/abc/photo',
    )
  })
})

describe('buildReminderMessage', () => {
  const params = {
    studentName: 'Omar',
    amountText: '150 EGP',
    dueText: '2026-12-15',
    orgName: 'Be Brand',
  }

  it('mentions the student, amount and due date in Arabic', () => {
    const msg = buildReminderMessage(params, T_AR)
    expect(msg).toContain('Omar')
    expect(msg).toContain('150 EGP')
    expect(msg).toContain('2026-12-15')
  })

  it('mentions the student, amount and due date in English', () => {
    const msg = buildReminderMessage(params, T_EN)
    expect(msg).toContain('Omar')
    expect(msg).toContain('150 EGP')
    expect(msg).toContain('2026-12-15')
  })

  it('omits the due-date line when there is no due date', () => {
    expect(buildReminderMessage({ ...params, dueText: null }, T_EN)).not.toContain('due')
  })
})

describe('buildReceiptText', () => {
  const params = {
    orgName: 'Be Brand',
    studentName: 'Omar',
    feeAmountText: '150 EGP',
    paidText: '150 EGP',
    remainingText: '0 EGP',
    description: 'December fees',
    issuedText: '10 Dec 2026',
  }

  it('contains the org, student, amounts and description in Arabic', () => {
    const msg = buildReceiptText(params, T_AR)
    expect(msg).toContain('Be Brand')
    expect(msg).toContain('Omar')
    expect(msg).toContain('150 EGP')
    expect(msg).toContain('December fees')
  })

  it('contains the same facts in English', () => {
    const msg = buildReceiptText(params, T_EN)
    expect(msg).toContain('Be Brand')
    expect(msg).toContain('Omar')
    expect(msg).toContain('December fees')
  })
})
