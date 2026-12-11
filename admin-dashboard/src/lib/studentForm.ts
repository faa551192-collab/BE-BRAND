/**
 * Student form schema (Phase H3) — Zod + react-hook-form.
 *
 * "Zod" = a schema library: the shape of the form and its rules live
 * in one place, and the error messages are Arabic. "react-hook-form"
 * = form state without re-rendering the whole page on every keystroke.
 * Empty phone fields become null (the backend stores null, not "").
 *
 * Phase 17 Step 9: the messages are localized — `studentSchemaFor(lang)`
 * builds the schema with the current language's messages (the default
 * export stays Arabic, so existing callers keep working). The Students
 * page rebuilds the schema when the language changes.
 */
import { z } from 'zod'
import { translateFor, type Lang } from './i18n'

/** Phase 21 Priority 1: Arabic keyboards type Arabic-Indic digits
 *  (٠١٢٣٤٥٦٧٨٩, U+0660–U+0669) or Eastern Arabic-Indic / Persian
 *  digits (۰۱۲۳۴۵۶۷۸۹, U+06F0–U+06F9). Map both ranges to ASCII 0-9
 *  so a phone typed on an Arabic keyboard passes validation and is
 *  stored normalized. Any other character is left untouched, so the
 *  existing "invalid characters" rule still rejects it. */
export function normalizePhoneDigits(value: string): string {
  // Unicode escapes, not literal digits: the step-9 hardcoded-Arabic
  // guard scans lib sources for Arabic literals outside i18n, and a
  // regex literal /[٠-٩۰-۹]/ would trip it. \u0660–\u0669 =
  // Arabic-Indic ٠–٩, \u06F0–\u06F9 = Eastern Arabic-Indic ۰–۹.
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (ch) => {
    const code = ch.codePointAt(0) as number
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660)
    return String(code - 0x06f0)
  })
}

/** Phase 22C (Small UX batch): Arabic search normalization. A name
 *  typed with أ must match a name stored with ا, and vice versa —
 *  same for ة/ه and ى/ي. Normalizes BOTH the search query and the
 *  compared values (the backend does the same mapping server-side,
 *  see `normalize_arabic_search` in backend/app/core.py — keep the
 *  two mappings in sync). Unicode escapes, not literal letters, for
 *  the same step-9 guard reason as above: \u0623 = أ, \u0625 = إ,
 *  \u0622 = آ, \u0627 = ا, \u0629 = ة, \u0647 = ه, \u0649 = ى,
 *  \u064a = ي. */
export function normalizeArabicSearch(value: string): string {
  return value.replace(/[\u0623\u0625\u0622\u0629\u0649]/g, (ch) => {
    switch (ch) {
      case '\u0623': // أ
      case '\u0625': // إ
      case '\u0622': // آ
        return '\u0627' // ا
      case '\u0629': // ة
        return '\u0647' // ه
      default: // \u0649 ى
        return '\u064a' // ي
    }
  })
}

/** Phase 22C: a phone number as a `tel:` link target. The displayed
 *  number stays exactly as stored; the href uses the normalized
 *  ASCII digits (Arabic-Indic digits mapped, spaces/dashes stripped,
 *  leading + kept) so tapping dials. Null when there is nothing to
 *  call. */
export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = normalizePhoneDigits(phone).replace(/[\s-]/g, '')
  if (!digits) return null
  return `tel:${digits}`
}

const GRADES = [
  '1', '2', '3', '4', '5', '6',
  'prep1', 'prep2', 'prep3',
  'sec1', 'sec2', 'sec3',
] as const

export function studentSchemaFor(lang: Lang) {
  // Normalize BEFORE validation (zod transform + pipe): an
  // Arabic-Indic number is validated and stored as ASCII digits,
  // and the 7–15 length rule applies to the normalized value.
  const phoneRule = z
    .string()
    .trim()
    .transform((v) => normalizePhoneDigits(v))
    .pipe(
      z.string().refine(
        (v) => v === '' || /^[0-9+\s-]{7,15}$/.test(v),
        translateFor(lang, 'invalidPhone'),
      ),
    )

  return z.object({
    full_name: z
      .string()
      .trim()
      .min(1, translateFor(lang, 'fullNameRequired'))
      .max(200, translateFor(lang, 'fullNameTooLong')),
    // Phase 18: the teacher-assigned student code (unique per org,
    // 1-20 chars; the backend answers 409 on a per-org conflict).
    code: z
      .string()
      .trim()
      .max(20, translateFor(lang, 'codeTooLong'))
      .optional(),
    grade_level: z.enum(GRADES, { error: translateFor(lang, 'pickGrade') }),
    phone: phoneRule,
    parent_phone: phoneRule,
    notes: z.string().trim().max(1000, translateFor(lang, 'notesTooLong')),
    // Phase 17 Step 2: the branch id, or '' for "the default branch".
    branch_id: z.string().optional(),
  })
}

export const studentSchema = studentSchemaFor('ar')

export type StudentFormValues = z.infer<typeof studentSchema>

export const EMPTY_STUDENT_FORM: StudentFormValues = {
  full_name: '',
  code: '',
  grade_level: 'prep1',
  phone: '',
  parent_phone: '',
  notes: '',
  branch_id: '',
}

/** Convert form values to the API payload ("" → null for phones/notes/branch).
 *  Phones are normalized again here as a safety net, in case a caller
 *  builds the payload from values that never went through the schema. */
export function studentFormToPayload(values: StudentFormValues) {
  const normalizedPhone = (v: string): string | null => {
    const trimmed = v.trim()
    return trimmed ? normalizePhoneDigits(trimmed) : null
  }
  return {
    full_name: values.full_name,
    code: values.code || null,
    grade_level: values.grade_level,
    phone: normalizedPhone(values.phone),
    parent_phone: normalizedPhone(values.parent_phone),
    notes: values.notes || null,
    branch_id: values.branch_id || null,
  }
}
