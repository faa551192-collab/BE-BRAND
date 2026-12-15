// Display formatting + the one label layer for backend enum codes.
// Raw codes (ORGANIZATION_OWNER, prep3, payment, ...) must never reach
// the UI: every screen renders them through roleLabel / gradeLabel /
// enumLabel (or text(), which routes known codes through enumLabel).

export type LabelLang = 'ar' | 'en'

const ROLES: Record<string, [string, string]> = {
  SUPER_ADMIN: ['مدير المنصة', 'Platform admin'],
  SUPER: ['مدير المنصة', 'Platform admin'],
  ORGANIZATION_OWNER: ['مالك المنظمة', 'Organization owner'],
  ADMIN: ['مدير', 'Admin'],
  TEACHER: ['مدرس', 'Teacher'],
  ASSISTANT: ['مساعد', 'Assistant'],
  STUDENT: ['طالب', 'Student'],
  PARENT: ['ولي أمر', 'Parent'],
}
export const ROLE_CODES = Object.keys(ROLES).filter(r => r !== 'SUPER')
export function roleLabel(v: unknown, lang: LabelLang = 'ar'): string {
  if (v === null || v === undefined || v === '') return ''
  const hit = ROLES[String(v).toUpperCase()]
  return hit ? hit[lang === 'en' ? 1 : 0] : 'عضو'
}

const GRADES: Record<string, [string, string]> = {
  prep1: ['أولى إعدادي', 'Prep 1'],
  prep2: ['ثانية إعدادي', 'Prep 2'],
  prep3: ['ثالثة إعدادي', 'Prep 3'],
  primary1: ['أولى ابتدائي', 'Primary 1'],
  primary2: ['ثانية ابتدائي', 'Primary 2'],
  primary3: ['ثالثة ابتدائي', 'Primary 3'],
  primary4: ['رابعة ابتدائي', 'Primary 4'],
  primary5: ['خامسة ابتدائي', 'Primary 5'],
  primary6: ['سادسة ابتدائي', 'Primary 6'],
  secondary1: ['أولى ثانوي', 'Secondary 1'],
  secondary2: ['ثانية ثانوي', 'Secondary 2'],
  secondary3: ['ثالثة ثانوي', 'Secondary 3'],
}
export const GRADE_OPTIONS: [string, string][] =
  ['prep1', 'prep2', 'prep3'].map(g => [g, GRADES[g][0]] as [string, string])
export function gradeLabel(v: unknown, lang: LabelLang = 'ar'): string {
  if (v === null || v === undefined || v === '') return ''
  const key = String(v).toLowerCase().replace(/[\s_-]/g, '')
  const hit = GRADES[key]
  if (hit) return hit[lang === 'en' ? 1 : 0]
  // Already-human grade text (Arabic) passes through; an unknown
  // code never leaks raw.
  return /[؀-ۿ]/.test(String(v)) ? String(v) : ''
}

// Every other backend code that can surface: kinds, statuses,
// audiences, modes, themes, sources, plans.
const ENUMS: Record<string, string> = {
  session: 'حصة', exam: 'امتحان', homework: 'واجب', fee: 'رسوم', fees: 'رسوم',
  payment: 'دفع مصروفات', event: 'حدث', lesson: 'درس', attendance: 'حضور',
  announcement: 'إعلان', reminder: 'تذكير', message: 'رسالة', student: 'طالب',
  group: 'مجموعة', organization: 'منظمة', subscription: 'اشتراك',
  present: 'حاضر', absent: 'غائب', late: 'متأخر', paid: 'مدفوع', partial: 'جزئي',
  overdue: 'متأخر السداد', unpaid: 'غير مدفوع', waived: 'معفي', none: 'بدون رسوم',
  active: 'نشط', inactive: 'غير نشط', trial: 'تجريبي', trialing: 'تجريبي',
  pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض',
  submitted: 'تم التسليم', missing: 'لم يسلّم', open: 'مفتوح', closed: 'مغلق',
  draft: 'مسودة', published: 'منشور', connected: 'متصل', disconnected: 'غير متصل',
  ok: 'سليم', healthy: 'سليم', expired: 'منتهي', cancelled: 'ملغي', canceled: 'ملغي',
  enabled: 'مفعّل', disabled: 'غير مفعّل', suspended: 'موقوف', archived: 'مؤرشف',
  all: 'الكل', students: 'الطلاب', parents: 'أولياء الأمور', teachers: 'المدرسون',
  staff: 'فريق العمل', mcq: 'اختيار من متعدد', forms: 'Google Forms',
  manual: 'يدوي', upload: 'رفع مباشر', youtube: 'يوتيوب', drive: 'Google Drive',
  video: 'فيديو', pdf: 'ملف PDF', link: 'رابط', file: 'ملف', image: 'صورة',
  mono: 'أبيض وأسود', blue: 'أزرق', custom: 'مخصص', 'be-brand': 'Be Brand',
  heritage: 'تراثي', branded: 'هويتي', lamp: 'المصباح', cinematic: 'سينمائي',
  silver: 'فضية', gold: 'ذهبية', platinum: 'بلاتينية', free: 'مجانية',
  monthly: 'شهري', yearly: 'سنوي', annual: 'سنوي',
}
/** Arabic label for a backend code; '' when unknown (never the raw code). */
export function enumLabel(v: unknown, lang: LabelLang = 'ar'): string {
  if (v === null || v === undefined || v === '') return ''
  const raw = String(v)
  const role = ROLES[raw.toUpperCase()]
  if (role) return role[lang === 'en' ? 1 : 0]
  const grade = gradeLabel(raw, lang)
  if (grade) return grade
  return ENUMS[raw.toLowerCase()] ?? ''
}
const isCode = (s: string) => /^[A-Z][A-Z0-9_]+$/.test(s) || /^[a-z]+(_[a-z]+)+$/.test(s)

// Bidi isolation: amounts/numbers/dates embedded in Arabic sentences
// are wrapped in Unicode LRI..PDI isolates so the digit run and the
// Arabic unit can never reorder into each other. Latin digits keep
// the run unambiguous; the unit label stays Arabic.
const isolate = (s: string) => '\u2066' + s + '\u2069'
export const money = (piasters: unknown): string =>
  typeof piasters === 'number' && Number.isFinite(piasters)
    // Only the digit run is LTR-isolated; the Arabic unit stays
    // outside so RTL order reads amount-then-unit, never garbled.
    ? `${isolate((piasters / 100).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 }))} ج.م`
    : '—'
export const num = (v: unknown): string =>
  typeof v === 'number' && Number.isFinite(v)
    ? isolate(v.toLocaleString('ar-EG-u-nu-latn')) : '—'
export const text = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'نعم' : 'لا'
  if (typeof v === 'number') return num(v)
  const s = String(v)
  const label = enumLabel(s)
  if (label) return label
  return isCode(s) ? 'غير محدد' : s
}
/** Name with a human fallback — a person/row is never titled '—'. */
export const nameOr = (v: unknown, fallback = 'بدون اسم'): string => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s && s !== '—' ? s : fallback
}
export const date = (v: unknown): string => {
  if (typeof v !== 'string' || !v) return '—'
  const d = new Date(v)
  if (isNaN(d.getTime())) return '—'
  // Manual DD/MM/YYYY: ar-EG locale strings embed RLM marks that
  // reorder the segments inside an isolate (15/12/2026 garbled).
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return isolate(`${dd}/${mm}/${d.getFullYear()}`)
}
/** Arabic label for a raw detail-dialog field key. */
const FIELD_LABELS: Record<string, string> = {
  id: 'المعرف', full_name: 'الاسم', student_name: 'الطالب', name: 'الاسم',
  title: 'العنوان', phone: 'الهاتف', parent_phone: 'هاتف ولي الأمر',
  email: 'البريد', code: 'الكود', grade_level: 'الصف', role: 'الدور',
  status: 'الحالة', fee_status: 'حالة الرسوم', kind: 'النوع', type: 'النوع',
  amount_piasters: 'المبلغ', monthly_fee_piasters: 'الرسوم الشهرية',
  price_piasters: 'السعر', due_date: 'الاستحقاق', created_at: 'أُنشئ في',
  updated_at: 'آخر تحديث', send_at: 'وقت الإرسال', audience: 'الجمهور',
  capacity: 'السعة', student_count: 'عدد الطلاب', total_marks: 'الدرجة الكلية',
  marks: 'الدرجة', score: 'المؤشر', points: 'النقاط', reason: 'السبب',
  slug: 'الرابط', address: 'العنوان', subscription_status: 'حالة الاشتراك',
  group_name: 'المجموعة', organization_name: 'المنظمة', is_read: 'قُرئ',
  session_date: 'تاريخ الحصة', starts_at: 'يبدأ في', ends_at: 'ينتهي في',
}
export const fieldLabel = (key: string): string => FIELD_LABELS[key] ?? 'بيان'
/** Detail-dialog value: money/date/enum aware by field key. */
export function fieldValue(key: string, v: unknown): string {
  if (key.endsWith('_piasters')) return money(v)
  if (key.endsWith('_at') || key.endsWith('_date')) return date(v)
  if (key === 'role') return roleLabel(v) || '—'
  if (key === 'grade_level') return gradeLabel(v) || '—'
  return text(v)
}
