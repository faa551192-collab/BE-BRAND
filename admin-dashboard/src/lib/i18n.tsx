/**
 * i18n (Phase H2): react-i18next is now the string engine.
 *
 * "react-i18next" = the standard React binding for i18next: it owns the
 * translation tables, falls back to Arabic when an English key is
 * missing, and supports interpolation for future strings.
 *
 * The pages keep the existing `useLang()` API (`t`, `lang`, `dir`,
 * `toggle`) unchanged — no page was rewritten for this migration; the
 * strings below are the same tables as before, now registered as
 * i18next resources and read back through `i18n.getFixedT(lang)`.
 * Arabic is the default and the fallback language.
 */
import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type Lang = 'ar' | 'en'

const STRINGS: Record<Lang, Record<string, string>> = {
  ar: {
    appName: 'Be Brand',
    appSubtitle: 'لوحة تحكم الأدمن',
    loginTitle: 'تسجيل الدخول',
    loginSubtitle: 'لوحة تحكم Be Brand — إدارة المنظمة',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    loginButton: 'دخول',
    loggingIn: 'جارٍ تسجيل الدخول…',
    logout: 'تسجيل الخروج',
    dashboard: 'لوحة التحكم',
    teacherHome: 'مجموعاتي',
    studentHome: 'صفحتي',
    parentHome: 'أولادي',
    myLessons: 'دروسي',
    myChildren: 'أولادي',
    organizations: 'المنظمات',
    students: 'الطلاب',
    groups: 'المجموعات',
    attendance: 'الحضور',
    exams: 'الامتحانات والدرجات',
    finance: 'المالية',
    notifications: 'الإشعارات',
    reports: 'التقارير',
    unread: 'غير مقروءة',
    markAllRead: 'تعليم الكل كمقروء',
    markRead: 'تعليم كمقروء',
    noNotifications: 'لا توجد إشعارات بعد',
    viewAll: 'عرض الكل',
    auditLog: 'سجل التدقيق',
    myFees: 'رسومي',
    totalBalance: 'المتبقي عليّ',
    totalPaid: 'المدفوع',
    totalFees: 'إجمالي الرسوم',
    paymentHistory: 'سجل المدفوعات',
    feeStatus: 'الحالة',
    dueDate: 'تاريخ الاستحقاق',
    noFees: 'لا توجد رسوم مسجلة بعد',
    noPayments: 'لا توجد مدفوعات بعد',
    studentReport: 'تقرير الطالب',
    groupReport: 'تقرير المجموعة',
    pickStudent: 'اختر طالبًا',
    pickGroup: 'اختر مجموعة',
    roster: 'الكشف',
    examsCount: 'الامتحانات',
    search: 'بحث…',
    loading: 'جارٍ التحميل…',
    empty: 'لا توجد بيانات بعد',
    error: 'حدث خطأ أثناء تحميل البيانات',
    retry: 'إعادة المحاولة',
    total: 'الإجمالي',
    save: 'حفظ',
    cancel: 'إلغاء',
    create: 'إضافة',
    edit: 'تعديل',
    delete: 'حذف',
    view: 'عرض',
    back: 'رجوع',
    previous: 'السابق',
    next: 'التالي',
    page: 'صفحة',
    of: 'من',
    actions: 'إجراءات',
    language: 'English',
    organization: 'المنظمة',
    noOrganization: 'لا توجد منظمة مرتبطة بحسابك بعد',
    platform: 'المنصة',
    subscription: 'الاشتراك',
    mySubscription: 'اشتراكي',
    plans: 'الباقات',
    planName: 'اسم الباقة',
    priceMonthly: 'السعر الشهري',
    trialDays: 'أيام التجربة',
    limits: 'الحدود',
    unlimited: 'غير محدود',
    statusTrial: 'تجريبي',
    statusActive: 'نشط',
    statusPastDue: 'متأخر الدفع',
    statusSuspended: 'موقوف',
    statusCancelled: 'ملغي',
    trialDaysLeft: 'أيام متبقية في التجربة',
    currentPlan: 'الباقة الحالية',
    usage: 'الاستخدام',
    changePlan: 'تغيير الباقة',
    changeStatus: 'تغيير الحالة',
    platformStats: 'إحصائيات المنصة',
    totalOrganizations: 'المنظمات',
    totalStudents: 'الطلاب',
    totalGroups: 'المجموعات',
    totalTeachers: 'المعلمون',
    totalPaymentsReceived: 'إجمالي المدفوعات المستلمة',
    provider: 'مزود الدفع',
    pastDueWarning: 'اشتراكك متأخر الدفع — إضافة طلاب أو مجموعات أو معلمين أو دروس جديدة متوقفة حتى تجدد الاشتراك. ما زال بإمكانك العمل وتسجيل المدفوعات.',
    suspendedWarning: 'اشتراكك موقوف — لا يمكنك إجراء أي تعديل؛ القراءة فقط متاحة. تواصل مع إدارة المنصة لاستعادة الوصول.',
    limitReached: 'وصلت إلى حد باقتك',
    createPlan: 'باقة جديدة',
    savePlan: 'حفظ الباقة',
    planSlug: 'المعرّف (slug)',
    planDescription: 'الوصف',
    planDefault: 'الباقة الافتراضية',
    planActive: 'مفعّلة',
    activate: 'تفعيل',
    deactivate: 'إيقاف',
    noPlans: 'لا توجد باقات بعد',
    subscriptionFor: 'اشتراك',
    orgStatus: 'الحالة',
    plan: 'الباقة',
    renewHint: 'للتجديد أو تغيير الباقة تواصل مع إدارة المنصة.',
    commandPaletteHint: 'الأسهم للتنقل · Enter للفتح · Esc للإغلاق',
  },
  en: {
    appName: 'Be Brand',
    appSubtitle: 'Admin Dashboard',
    loginTitle: 'Sign in',
    loginSubtitle: 'Be Brand admin dashboard — manage your organization',
    email: 'Email',
    password: 'Password',
    loginButton: 'Sign in',
    loggingIn: 'Signing in…',
    logout: 'Sign out',
    dashboard: 'Dashboard',
    teacherHome: 'My workspace',
    studentHome: 'My page',
    parentHome: 'My children',
    myLessons: 'My lessons',
    myChildren: 'My children',
    organizations: 'Organizations',
    students: 'Students',
    groups: 'Groups',
    attendance: 'Attendance',
    exams: 'Exams & Grades',
    finance: 'Finance',
    notifications: 'Notifications',
    reports: 'Reports',
    unread: 'Unread',
    markAllRead: 'Mark all as read',
    markRead: 'Mark as read',
    noNotifications: 'No notifications yet',
    viewAll: 'View all',
    auditLog: 'Audit log',
    myFees: 'My fees',
    totalBalance: 'Balance due',
    totalPaid: 'Paid',
    totalFees: 'Total fees',
    paymentHistory: 'Payment history',
    feeStatus: 'Status',
    dueDate: 'Due date',
    noFees: 'No fees recorded yet',
    noPayments: 'No payments yet',
    studentReport: 'Student report',
    groupReport: 'Group report',
    pickStudent: 'Pick a student',
    pickGroup: 'Pick a group',
    roster: 'Roster',
    examsCount: 'Exams',
    search: 'Search…',
    loading: 'Loading…',
    empty: 'No data yet',
    error: 'Failed to load data',
    retry: 'Retry',
    total: 'Total',
    save: 'Save',
    cancel: 'Cancel',
    create: 'Add',
    edit: 'Edit',
    delete: 'Delete',
    view: 'View',
    back: 'Back',
    previous: 'Previous',
    next: 'Next',
    page: 'Page',
    of: 'of',
    actions: 'Actions',
    language: 'العربية',
    organization: 'Organization',
    noOrganization: 'No organization is linked to your account yet',
    platform: 'Platform',
    subscription: 'Subscription',
    mySubscription: 'My subscription',
    plans: 'Plans',
    planName: 'Plan name',
    priceMonthly: 'Monthly price',
    trialDays: 'Trial days',
    limits: 'Limits',
    unlimited: 'Unlimited',
    statusTrial: 'Trial',
    statusActive: 'Active',
    statusPastDue: 'Past due',
    statusSuspended: 'Suspended',
    statusCancelled: 'Cancelled',
    trialDaysLeft: 'trial days left',
    currentPlan: 'Current plan',
    usage: 'Usage',
    changePlan: 'Change plan',
    changeStatus: 'Change status',
    platformStats: 'Platform stats',
    totalOrganizations: 'Organizations',
    totalStudents: 'Students',
    totalGroups: 'Groups',
    totalTeachers: 'Teachers',
    totalPaymentsReceived: 'Total payments received',
    provider: 'Payment provider',
    pastDueWarning: 'Your subscription is past due — adding students, groups, teachers or lessons is frozen until you renew. You can still operate and record payments.',
    suspendedWarning: 'Your subscription is suspended — no changes are possible; read-only access only. Contact the platform administrator to restore access.',
    limitReached: 'You reached your plan limit',
    createPlan: 'New plan',
    savePlan: 'Save plan',
    planSlug: 'Slug',
    planDescription: 'Description',
    planDefault: 'Default plan',
    planActive: 'Active',
    activate: 'Activate',
    deactivate: 'Deactivate',
    noPlans: 'No plans yet',
    subscriptionFor: 'Subscription',
    orgStatus: 'Status',
    plan: 'Plan',
    renewHint: 'To renew or change your plan, contact the platform administrator.',
    commandPaletteHint: 'Arrows to move · Enter to open · Esc to close',
  },
} as const

export type Strings = Record<string, string>

interface LangState {
  lang: Lang
  dir: 'rtl' | 'ltr'
  t: Strings
  toggle: () => void
}

const LangContext = createContext<LangState | null>(null)

const LANG_KEY = 'be-brand-lang'

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: {
      ar: { translation: STRINGS.ar },
      en: { translation: STRINGS.en },
    },
    lng: 'ar',
    fallbackLng: 'ar',
    interpolation: { escapeValue: false },
  })
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY)
    return saved === 'en' ? 'en' : 'ar'
  })

  const dir = lang === 'ar' ? 'rtl' : 'ltr'

  // Subscribe to i18next so a language switch re-renders consumers.
  useTranslation()

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = dir
    localStorage.setItem(LANG_KEY, lang)
    void i18n.changeLanguage(lang)
  }, [lang, dir])

  const value = useMemo<LangState>(() => {
    // getFixedT(lang) reads from the i18next resource store for exactly
    // this language (falling back to Arabic), so the record is correct
    // on the first render after a toggle — no async-switch flash.
    const fixedT = i18n.getFixedT(lang)
    const t: Strings = Object.fromEntries(
      Object.keys(STRINGS[lang]).map((key) => [key, fixedT(key)]),
    )
    return {
      lang,
      dir,
      t,
      toggle: () => setLang((l) => (l === 'ar' ? 'en' : 'ar')),
    }
  }, [lang, dir])

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

export function useLang(): LangState {
  const ctx = useContext(LangContext)
  if (!ctx) throw new Error('useLang must be used inside LanguageProvider')
  return ctx
}
