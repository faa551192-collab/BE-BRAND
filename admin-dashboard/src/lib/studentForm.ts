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

const GRADES = [
  '1', '2', '3', '4', '5', '6',
  'prep1', 'prep2', 'prep3',
  'sec1', 'sec2', 'sec3',
] as const

export function studentSchemaFor(lang: Lang) {
  const phoneRule = z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^[0-9+\s-]{7,15}$/.test(v),
      translateFor(lang, 'invalidPhone'),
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

/** Convert form values to the API payload ("" → null for phones/notes/branch). */
export function studentFormToPayload(values: StudentFormValues) {
  return {
    full_name: values.full_name,
    code: values.code || null,
    grade_level: values.grade_level,
    phone: values.phone || null,
    parent_phone: values.parent_phone || null,
    notes: values.notes || null,
    branch_id: values.branch_id || null,
  }
}
