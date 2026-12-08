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

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY)
    return saved === 'en' ? 'en' : 'ar'
  })

  const dir = lang === 'ar' ? 'rtl' : 'ltr'

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = dir
    localStorage.setItem(LANG_KEY, lang)
  }, [lang, dir])

  const value = useMemo<LangState>(
    () => ({
      lang,
      dir,
      t: STRINGS[lang],
      toggle: () => setLang((l) => (l === 'ar' ? 'en' : 'ar')),
    }),
    [lang, dir],
  )

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

export function useLang(): LangState {
  const ctx = useContext(LangContext)
  if (!ctx) throw new Error('useLang must be used inside LanguageProvider')
  return ctx
}
