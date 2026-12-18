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
  draft: 'مسودة', published: 'منشور', scheduled: 'مجدول', connected: 'متصل', disconnected: 'غير متصل',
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
  cash: 'نقدًا', transfer: 'تحويل', other: 'أخرى', vodafone_cash: 'فودافون كاش',
  instapay: 'InstaPay', waiver: 'إعفاء',
}
// Wave 2A: English twins of ENUMS (same keys). enumLabel(v,'en')
// returns these; Arabic stays the default everywhere else.
const ENUMS_EN: Record<string, string> = {
  session: 'Session', exam: 'Exam', homework: 'Homework', fee: 'Fees', fees: 'Fees',
  payment: 'Fee payment', event: 'Event', lesson: 'Lesson', attendance: 'Attendance',
  announcement: 'Announcement', reminder: 'Reminder', message: 'Message', student: 'Student',
  group: 'Group', organization: 'Organization', subscription: 'Subscription',
  present: 'Present', absent: 'Absent', late: 'Late', paid: 'Paid', partial: 'Partial',
  overdue: 'Overdue', unpaid: 'Unpaid', waived: 'Waived', none: 'No fees',
  active: 'Active', inactive: 'Inactive', trial: 'Trial', trialing: 'Trial',
  pending: 'Pending review', approved: 'Approved', rejected: 'Rejected',
  submitted: 'Submitted', missing: 'Missing', open: 'Open', closed: 'Closed',
  draft: 'Draft', published: 'Published', scheduled: 'Scheduled', connected: 'Connected', disconnected: 'Disconnected',
  ok: 'Healthy', healthy: 'Healthy', expired: 'Expired', cancelled: 'Cancelled', canceled: 'Cancelled',
  enabled: 'Enabled', disabled: 'Disabled', suspended: 'Suspended', archived: 'Archived',
  all: 'All', students: 'Students', parents: 'Parents', teachers: 'Teachers',
  staff: 'Staff', mcq: 'Multiple choice', forms: 'Google Forms',
  manual: 'Manual', upload: 'Direct upload', youtube: 'YouTube', drive: 'Google Drive',
  video: 'Video', pdf: 'PDF file', link: 'Link', file: 'File', image: 'Image',
  mono: 'Black & white', blue: 'Blue', custom: 'Custom', 'be-brand': 'Be Brand',
  heritage: 'Heritage', branded: 'My identity', lamp: 'Lamp', cinematic: 'Cinematic',
  silver: 'Silver', gold: 'Gold', platinum: 'Platinum', free: 'Free',
  monthly: 'Monthly', yearly: 'Yearly', annual: 'Yearly',
  cash: 'Cash', transfer: 'Transfer', other: 'Other', vodafone_cash: 'Vodafone Cash',
  instapay: 'InstaPay', waiver: 'Waiver',
}
/** Label for a backend code in the UI language; '' when unknown (never the raw code). */
export function enumLabel(v: unknown, lang: LabelLang = 'ar'): string {
  if (v === null || v === undefined || v === '') return ''
  const raw = String(v)
  const role = ROLES[raw.toUpperCase()]
  if (role) return role[lang === 'en' ? 1 : 0]
  const grade = gradeLabel(raw, lang)
  if (grade) return grade
  return (lang === 'en' ? ENUMS_EN : ENUMS)[raw.toLowerCase()] ?? ''
}
const isCode = (s: string) => /^[A-Z][A-Z0-9_]+$/.test(s) || /^[a-z]+(_[a-z]+)+$/.test(s)

// Bidi isolation: amounts/numbers/dates embedded in Arabic sentences
// are wrapped in Unicode LRI..PDI isolates so the digit run and the
// Arabic unit can never reorder into each other. Latin digits keep
// the run unambiguous; the unit label stays Arabic.
const isolate = (s: string) => '\u2066' + s + '\u2069'
// One numeral system app-wide: Arabic labels, Western digits 0-9.
// Raw 'ar-EG' renders Eastern Arabic numerals (٢٠٢٦) and must never
// be used directly — every date/time/number goes through here.
export const AR_LATN = 'ar-EG-u-nu-latn'
export const CURRENCY_LABEL = 'ج.م'
export const moneyParts = (piasters: unknown, lang: LabelLang = 'ar'): { amount: string; unit: string } | null =>
  typeof piasters === 'number' && Number.isFinite(piasters)
    ? { amount: (piasters / 100).toLocaleString(AR_LATN, { maximumFractionDigits: 2 }),
        unit: lang === 'en' ? 'EGP' : CURRENCY_LABEL }
    : null
export const money = (piasters: unknown, lang: LabelLang = 'ar'): string => {
  const parts = moneyParts(piasters, lang) ?? { amount: '0', unit: lang === 'en' ? 'EGP' : CURRENCY_LABEL }
  return `${isolate(parts.amount)} ${parts.unit}`
}
export const num = (v: unknown): string =>
  isolate((typeof v === 'number' && Number.isFinite(v) ? v : 0)
    .toLocaleString(AR_LATN))
/** Central percent formatter (Wave 1 closure C2): the ONLY way a
 *  percent renders. The whole "100%" run is bidi-isolated so the
 *  neutral % can never jump to the front in RTL ("%100" bug). */
export const formatPercent = (v: unknown): string => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0
  return isolate(`${n.toLocaleString(AR_LATN)}%`)
}
export const text = (v: unknown, lang: LabelLang = 'ar'): string => {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'boolean') return lang === 'en' ? (v ? 'Yes' : 'No') : v ? 'نعم' : 'لا'
  if (typeof v === 'number') return num(v)
  const s = String(v)
  // A raw UUID is never user-facing text (detail sheets showed the
  // fee id verbatim before the break-system polish fix).
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return ''
  if (/^01[0-9]{9}$/.test(s) && /^0+$/.test(s.slice(2))) return ''
  const label = enumLabel(s, lang)
  if (label) return label
  return isCode(s) ? '' : s
}
/** Name with a human fallback — a person/row is never titled '—'. */
export const nameOr = (v: unknown, fallback = 'بدون اسم'): string => {
  const s = typeof v === 'string' ? v.trim() : ''
  const placeholder = s === '—' || s === '-'
    || /^(طالب|student)\s*\d+$/i.test(s) || /^01[0-9]{9}$/.test(s)
  return s && !placeholder ? s : fallback
}
export const date = (v: unknown): string => {
  if (typeof v !== 'string' || !v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return ''
  // Manual DD/MM/YYYY: ar-EG locale strings embed RLM marks that
  // reorder the segments inside an isolate (15/12/2026 garbled).
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return isolate(`${dd}/${mm}/${d.getFullYear()}`)
}
/** Date + time, Western digits: 16/12/2026، 12:00 ص (isolated). */
export const dateTime = (v: unknown, lang: LabelLang = 'ar'): string => {
  if (typeof v !== 'string' || !v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return ''
  // Manual like date(): ar-EG locale strings embed RLM marks between
  // segments (16\u200f/12\u200f/2026) that garble inside an isolate.
  const dd = String(d.getDate()).padStart(2, '0')
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const h = d.getHours(), mi = String(d.getMinutes()).padStart(2, '0')
  const ampm = lang === 'en' ? (h < 12 ? 'AM' : 'PM') : h < 12 ? 'ص' : 'م'
  const sep = lang === 'en' ? ', ' : '، '
  return `${isolate(`${dd}/${mo}/${d.getFullYear()}${sep}${h % 12 || 12}:${mi}`)} ${ampm}`
}
/** Long Arabic day label, Western digits: الأربعاء، 16 ديسمبر. */
export const dateLong = (d: Date, lang: LabelLang = 'ar'): string =>
  d.toLocaleDateString(lang === 'en' ? 'en-GB' : AR_LATN, { weekday: 'long', day: 'numeric', month: 'long' })
    .replace(/[\u200e\u200f]/g, '')
/** Short weekday for the day strip: الأربعاء → الأربـعاء (no digits). */
export const weekdayShort = (d: Date, lang: LabelLang = 'ar'): string =>
  d.toLocaleDateString(lang === 'en' ? 'en-GB' : AR_LATN, { weekday: 'short' }).replace(/[\u200e\u200f]/g, '')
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
  // Fee/payment rows name money without the _piasters suffix
  // (amount/paid/waived/balance are piasters — see fieldValue).
  amount: 'المبلغ', paid: 'المدفوع', waived: 'المعفي', balance: 'المتبقي',
  currency: 'العملة', description: 'الوصف', method: 'طريقة الدفع',
  discount: 'الخصم', collected: 'المُحصَّل', expected: 'المتوقع',
  remaining: 'المتبقي', notes: 'ملاحظات', body: 'النص', message: 'الرسالة',
  subject: 'المادة', unit: 'الوحدة', chapter: 'الفصل', month: 'الشهر',
  year: 'السنة', percentage: 'النسبة', total: 'الإجمالي', rank: 'الترتيب',
  teacher_name: 'المدرس', branch_name: 'الفرع', guardian_name: 'ولي الأمر',
  plan: 'الخطة', level: 'المستوى', school: 'المدرسة', city: 'المدينة',
  day: 'اليوم', time: 'الوقت', location: 'المكان', reference: 'المرجع',
  provider: 'المزود', channel: 'القناة', duration_minutes: 'المدة بالدقائق',
  question_count: 'عدد الأسئلة', present_count: 'الحاضرون',
  absent_count: 'الغائبون', birth_date: 'تاريخ الميلاد', gender: 'النوع',
  scheduled_at: 'وقت الجدولة', sent_at: 'وقت الإرسال', read_at: 'وقت القراءة',
  joined_at: 'تاريخ الانضمام', submitted_at: 'وقت التسليم',
}
const FIELD_LABELS_EN: Record<string, string> = {
  id: 'ID', full_name: 'Name', student_name: 'Student', name: 'Name',
  title: 'Title', phone: 'Phone', parent_phone: 'Parent phone',
  email: 'Email', code: 'Code', grade_level: 'Grade', role: 'Role',
  status: 'Status', fee_status: 'Fee status', kind: 'Type', type: 'Type',
  amount_piasters: 'Amount', monthly_fee_piasters: 'Monthly fees',
  price_piasters: 'Price', due_date: 'Due date', created_at: 'Created at',
  updated_at: 'Last updated', send_at: 'Send time', audience: 'Audience',
  capacity: 'Capacity', student_count: 'Students', total_marks: 'Total marks',
  marks: 'Marks', score: 'Score', points: 'Points', reason: 'Reason',
  slug: 'Link', address: 'Address', subscription_status: 'Subscription status',
  group_name: 'Group', organization_name: 'Organization', is_read: 'Read',
  session_date: 'Session date', starts_at: 'Starts at', ends_at: 'Ends at',
  amount: 'Amount', paid: 'Paid', waived: 'Waived', balance: 'Remaining',
  currency: 'Currency', description: 'Description', method: 'Payment method',
  discount: 'Discount', collected: 'Collected', expected: 'Expected',
  remaining: 'Remaining', notes: 'Notes', body: 'Text', message: 'Message',
  subject: 'Subject', unit: 'Unit', chapter: 'Chapter', month: 'Month',
  year: 'Year', percentage: 'Percentage', total: 'Total', rank: 'Rank',
  teacher_name: 'Teacher', branch_name: 'Branch', guardian_name: 'Guardian',
  plan: 'Plan', level: 'Level', school: 'School', city: 'City',
  day: 'Day', time: 'Time', location: 'Location', reference: 'Reference',
  provider: 'Provider', channel: 'Channel', duration_minutes: 'Duration (minutes)',
  question_count: 'Questions', present_count: 'Present',
  absent_count: 'Absent', birth_date: 'Birth date', gender: 'Gender',
  scheduled_at: 'Scheduled at', sent_at: 'Sent at', read_at: 'Read at',
  joined_at: 'Joined at', submitted_at: 'Submitted at',
}
/** True only for keys with a real human label. Detail sheets render
 *  labelled fields only — an unknown key is hidden, never shown
 *  under a repeated generic label ('بيان' ×6 in the fee sheet). */
export const hasFieldLabel = (key: string): boolean => key in FIELD_LABELS
export const fieldLabel = (key: string, lang: LabelLang = 'ar'): string =>
  (lang === 'en' ? FIELD_LABELS_EN : FIELD_LABELS)[key] ?? ''
/** Money keys whose values are piasters even without the suffix. */
const MONEY_KEYS = new Set(['amount', 'paid', 'waived', 'balance',
  'discount', 'collected', 'expected', 'remaining'])
/** Detail-dialog value: money/date/enum aware by field key. */
export function fieldValue(key: string, v: unknown, lang: LabelLang = 'ar'): string {
  if (key.endsWith('_piasters') || MONEY_KEYS.has(key)) return money(v, lang)
  if (key === 'currency') return String(v).toUpperCase() === 'EGP'
    ? (lang === 'en' ? 'Egyptian pound' : 'جنيه مصري') : text(v, lang)
  if (key.endsWith('_at') || key.endsWith('_date')) return date(v)
  if (key === 'role') return roleLabel(v, lang)
  if (key === 'grade_level') return gradeLabel(v, lang)
  return text(v, lang)
}

/** Fusha plural: 0/1/2/few(3-10)/many(11-99)/other(100+).
    Counts always render (0 included) — never a '—' placeholder. */
export function pluralAr(n: number, forms: {
  zero: string; one: string; two: string; few: string; many: string; other: string
}): string {
  const c = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  if (c === 0) return forms.zero
  if (c === 1) return forms.one
  if (c === 2) return forms.two
  if (c <= 10) return `${c} ${forms.few}`
  if (c <= 99) return `${c} ${forms.many}`
  return `${c} ${forms.other}`
}
const P = (zero: string, one: string, two: string, few: string, many: string, other: string) =>
  (n: number) => pluralAr(n, { zero, one, two, few, many, other })
export const eventsAr = P('لا أحداث', 'حدث واحد', 'حدثان', 'أحداث', 'حدثًا', 'حدث')
export const studentsAr = P('لا طلاب', 'طالب واحد', 'طالبان', 'طلاب', 'طالبًا', 'طالب')
export const childrenAr = P('لا أبناء مسجلون', 'ابن واحد', 'ابنان', 'أبناء', 'ابنًا', 'ابن')
export const childrenLabel = (n: number, lang: LabelLang = 'ar'): string =>
  lang === 'en' ? (n === 0 ? 'No children registered' : n === 1 ? '1 child' : `${n} children`)
    : childrenAr(n)
/** /me/children returns a bare array; tolerate a wrapped shape too. */
export const childrenRows = <T,>(data: unknown): T[] =>
  Array.isArray(data) ? data as T[]
    : Array.isArray((data as { children?: unknown } | null)?.children)
      ? (data as { children: T[] }).children : []
export const groupsAr = P('لا مجموعات', 'مجموعة واحدة', 'مجموعتان', 'مجموعات', 'مجموعة', 'مجموعة')
export const examsAr = P('لا امتحانات', 'امتحان واحد', 'امتحانان', 'امتحانات', 'امتحانًا', 'امتحان')
export const questionsAr = P('لا أسئلة', 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالًا', 'سؤال')
export const sessionsAr = P('لا حصص', 'حصة واحدة', 'حصتان', 'حصص', 'حصة', 'حصة')
export const lessonsAr = P('لا دروس', 'درس واحد', 'درسان', 'دروس', 'درسًا', 'درس')
export const membersAr = P('لا أعضاء', 'عضو واحد', 'عضوان', 'أعضاء', 'عضوًا', 'عضو')
export const branchesAr = P('لا فروع', 'فرع واحد', 'فرعان', 'فروع', 'فرعًا', 'فرع')
export const organizationsAr = P('لا منظمات', 'منظمة واحدة', 'منظمتان', 'منظمات', 'منظمة', 'منظمة')
export const requestsAr = P('لا طلبات', 'طلب واحد', 'طلبان', 'طلبات', 'طلبًا', 'طلب')
export const notificationsAr = P('لا إشعارات', 'إشعار واحد', 'إشعاران', 'إشعارات', 'إشعارًا', 'إشعار')
export const pointsAr = P('لا نقاط', 'نقطة واحدة', 'نقطتان', 'نقاط', 'نقطة', 'نقطة')
export const minutesAr = P('لا دقائق', 'دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة', 'دقيقة')
export const daysAr = P('لا أيام', 'يوم واحد', 'يومان', 'أيام', 'يومًا', 'يوم')

/** Wave 2A: counted noun in the UI language. Arabic keeps the fusha
 *  plural forms (studentsAr…); English is 0/1/many with the given
 *  [zero, one, many] words, e.g. countLabel(2, studentsAr,
 *  ['No students', '1 student', 'students'], lang) = '2 students'. */
export function countLabel(
  n: number,
  arFn: (n: number) => string,
  en: [zero: string, one: string, many: string],
  lang: LabelLang = 'ar',
): string {
  if (lang !== 'en') return arFn(n)
  const c = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  return c === 0 ? en[0] : c === 1 ? en[1] : `${c} ${en[2]}`
}
