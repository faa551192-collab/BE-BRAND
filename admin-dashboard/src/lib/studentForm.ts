/**
 * Student form schema (Phase H3) — Zod + react-hook-form.
 *
 * "Zod" = a schema library: the shape of the form and its rules live
 * in one place, and the error messages are Arabic. "react-hook-form"
 * = form state without re-rendering the whole page on every keystroke.
 * Empty phone fields become null (the backend stores null, not "").
 */
import { z } from 'zod'

const GRADES = [
  '1', '2', '3', '4', '5', '6',
  'prep1', 'prep2', 'prep3',
  'sec1', 'sec2', 'sec3',
] as const

const phoneRule = z
  .string()
  .trim()
  .refine(
    (v) => v === '' || /^[0-9+\s-]{7,15}$/.test(v),
    'رقم الهاتف غير صحيح — أرقام فقط (7–15 رقمًا)',
  )

export const studentSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, 'الاسم الكامل مطلوب')
    .max(200, 'الاسم طويل جدًا (200 حرف كحد أقصى)'),
  grade_level: z.enum(GRADES, { error: 'اختر الصف الدراسي' }),
  phone: phoneRule,
  parent_phone: phoneRule,
  notes: z.string().trim().max(1000, 'الملاحظات طويلة جدًا (1000 حرف كحد أقصى)'),
})

export type StudentFormValues = z.infer<typeof studentSchema>

export const EMPTY_STUDENT_FORM: StudentFormValues = {
  full_name: '',
  grade_level: 'prep1',
  phone: '',
  parent_phone: '',
  notes: '',
}

/** Convert form values to the API payload ("" → null for phones/notes). */
export function studentFormToPayload(values: StudentFormValues) {
  return {
    full_name: values.full_name,
    grade_level: values.grade_level,
    phone: values.phone || null,
    parent_phone: values.parent_phone || null,
    notes: values.notes || null,
  }
}
