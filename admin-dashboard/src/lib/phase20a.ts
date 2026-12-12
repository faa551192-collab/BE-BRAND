// Phase 20A — daily-operation helpers (pure, tested in
// src/__tests__/phase20a.test.ts). Money formatting stays with the
// caller (formatEgp / formatMoney) so these helpers never touch
// piasters directly — they take pre-formatted strings.
//
// The WhatsApp message templates live in i18n (waReminder*/waReceipt*)
// and are passed in as `t`: the hardcoded-Arabic guard forbids Arabic
// literals anywhere else in src, and the templates must localize.

import type { Group, GroupSchedule } from './types'
import { API_URL } from './api'
import { fmt, type StringsSubset } from './i18n'

/** The group cannot take another student. */
export function isGroupFull(group: Pick<Group, 'student_count' | 'capacity'>): boolean {
  return group.capacity != null && group.student_count >= group.capacity
}

/** "Sat 16:00 · Tue 18:00" from real schedule rows. `weekdayNames`
 *  is the i18n weekday list (index 0 = Sunday, JS getDay order).
 *  Returns null when the group has no schedule rows. */
export function formatSchedules(
  schedules: GroupSchedule[] | undefined,
  weekdayNames: string[],
): string | null {
  if (!schedules || schedules.length === 0) return null
  const sorted = [...schedules].sort(
    (a, b) =>
      a.weekday - b.weekday || a.start_time.localeCompare(b.start_time),
  )
  return sorted
    .map((s) => {
      const day = weekdayNames[s.weekday] ?? String(s.weekday)
      const end = s.end_time ? `–${s.end_time}` : ''
      return `${day} ${s.start_time}${end}`
    })
    .join(' · ')
}

/** Resolve a relative photo endpoint ("/students/<id>/photo")
 *  against the API base (which carries /api/v1), for <img src>.
 *  `new URL(path, API_URL)` dropped the /api/v1 prefix for
 *  absolute paths — the same 404 bug as the org logo. Absolute
 *  URLs pass through untouched. */
export function resolvePhotoUrl(
  photoUrl: string | null | undefined,
): string | null {
  if (!photoUrl) return null
  if (/^https?:\/\//.test(photoUrl)) return photoUrl
  if (photoUrl.startsWith('/api/v1/')) {
    return `${API_URL.replace(/\/api\/v1\/?$/, '')}${photoUrl}`
  }
  return `${API_URL}${photoUrl.startsWith('/') ? '' : '/'}${photoUrl}`
}

export interface ReminderParams {
  studentName: string
  amountText: string
  dueText: string | null
  orgName: string
}

/** The prefilled WhatsApp reminder text for a late payer. */
export function buildReminderMessage(
  params: ReminderParams,
  t: StringsSubset<'waReminderStart' | 'waReminderDue' | 'waReminderEnd'>,
): string {
  const { studentName, amountText, dueText, orgName } = params
  return (
    fmt(t.waReminderStart, { org: orgName, student: studentName, amount: amountText }) +
    (dueText ? fmt(t.waReminderDue, { due: dueText }) : '') +
    t.waReminderEnd
  )
}

export interface ReceiptTextParams {
  orgName: string | null
  studentName: string | null
  feeAmountText: string
  paidText: string
  remainingText: string
  description: string | null
  issuedText: string
}

/** The receipt as plain text for WhatsApp (wa.me prefill). */
export function buildReceiptText(
  params: ReceiptTextParams,
  t: StringsSubset<
    | 'waReceiptTitle'
    | 'waReceiptStudent'
    | 'waReceiptFee'
    | 'waReceiptTotal'
    | 'waReceiptPaid'
    | 'waReceiptRemaining'
    | 'waReceiptIssued'
  >,
): string {
  const {
    orgName,
    studentName,
    feeAmountText,
    paidText,
    remainingText,
    description,
    issuedText,
  } = params
  return [
    fmt(t.waReceiptTitle, { org: orgName ?? '' }),
    fmt(t.waReceiptStudent, { student: studentName ?? '' }),
    description ? fmt(t.waReceiptFee, { desc: description }) : null,
    fmt(t.waReceiptTotal, { amount: feeAmountText }),
    fmt(t.waReceiptPaid, { amount: paidText }),
    fmt(t.waReceiptRemaining, { amount: remainingText }),
    fmt(t.waReceiptIssued, { date: issuedText }),
  ]
    .filter(Boolean)
    .join('\n')
}
