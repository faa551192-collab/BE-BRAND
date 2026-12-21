import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
export type Lang = 'ar'|'en'
// Fix Round 3.1: shell + role homes + login strings live here so
// bb-lang=en renders a real English body, not only dir=ltr with
// hardcoded Arabic. Arabic values are byte-identical to the strings
// they replaced (default RTL experience unchanged).
// Wave 2A: deeper screens translate through tx() — gettext-style,
// Arabic source string as key, English table lazy-loaded from
// strings-en.ts only when lang=en (0 bytes initial; precache-excluded
// by name in vite.config). Missing entry or failed load = Arabic
// fallback, never a blank or a raw key.
const dict = {
  ar: { home:'الرئيسية', students:'الطلاب', groups:'المجموعات', attendance:'الحضور', calendar:'التقويم', exams:'الامتحانات', homework:'الواجب', lessons:'الدروس', finance:'المالية', collection:'سجل التحصيل', auditLogs:'سجل العمليات', reports:'التقارير', revision:'المراجعة', smart:'أدوات ذكية', platform:'المنصة', subscription:'الاشتراك', organizations:'المنظمات', profile:'الحساب الشخصي', notifications:'الإشعارات', scan:'مسح QR', mcq:'محرر الأسئلة', print:'كشف الطباعة', import:'استيراد الطلاب', whatsapp:'واتساب', leaderboard:'الأبطال', branches:'الفروع', exports:'التصدير والأمان', identity:'الهوية', payments:'طرق الدفع', login:'تسجيل الدخول', logout:'تسجيل الخروج', search:'بحث…', add:'إضافة', save:'حفظ', cancel:'إلغاء', delete:'حذف', retry:'حاول مرة أخرى', empty:'لا توجد بيانات بعد', loading:'جارٍ التحميل…', offline:'أنت غير متصل بالإنترنت، وقد لا تكون البيانات المعروضة محدثة', collected:'المُحصَّل حتى الآن', expected:'المتوقع', remaining:'المتبقي',
    menu:'القائمة', mainMenu:'القائمة الرئيسية', globalSearch:'بحث شامل', myAccount:'حسابي', quickAdd:'إضافة سريعة', profileLink:'الملف الشخصي', organization:'المؤسسة', uiSounds:'أصوات الواجهة', soundOn:'الصوت: مفعّل', soundOff:'الصوت: مكتوم', dock:'التنقل السفلي',
    navCore:'الأساسي', navManage:'الإدارة', navPlatform:'المنصة', navMore:'المزيد',
    quickNewStudent:'طالب جديد', quickNewGroup:'مجموعة جديدة', quickScan:'مسح حضور QR', quickNewExam:'امتحان جديد', quickNewHomework:'واجب جديد', quickNewLesson:'درس جديد',
    searchPlaceholder:'ابحث عن طالب أو مجموعة…', searchMin:'اكتب حرفين على الأقل', searchFailed:'البحث تعثّر — جرّب تاني', searchNoResults:'لا نتائج لـ',
    homeFinance:'مالية الشهر', homeTeacher:'حصص اليوم', homeStudent:'رحلة التعلم', homeParent:'متابعة الأبناء', homeCenter:'إدارة المركز', homeAssistant:'مهامي اليوم', backHome:'العودة للرئيسية', greeting:'مرحبًا،',
    followUpLate:'متابعة المتأخرين', gradeLevel:'الصف الدراسي', registeredChildren:'الأبناء المسجلون', presentToday:'الحاضرون اليوم',
    studentFallback:'طالب', unnamedChild:'ابن بدون اسم', noChildren:'لا أبناء مسجلون بعد', currentChild:'المتابعة الحالية', absentToday:'الغائبون اليوم',
    followClasses:'تابع حصصك ودرجاتك', keepGoing:'واصل', ready:'مستعد',
    chooseChild:'اختيار الابن', children:'الأبناء', studentSummary:'ملخص الطالب', sections:'أقسام', latestActivity:'آخر النشاط',
    reportsFollow:'تقارير المتابعة', attendanceToday:'حضور اليوم', myGroups:'مجموعاتي', myExams:'امتحاناتي', classSchedule:'جدول الحصص',
    gradesChampions:'الدرجات والبطولة', alerts:'التنبيهات', childrenSchedule:'مواعيد الأبناء', childrenAttendance:'حضور الأبناء', childrenProgress:'تقدم الأبناء',
    welcomeBack:'مرحبًا بعودتك', phoneOrEmail:'رقم الهاتف أو البريد', password:'كلمة المرور', verifyCode:'رمز التحقق', signingIn:'جارٍ تسجيل الدخول…',
    forgotPassword:'نسيت كلمة المرور؟', teacherFreeMonth:'للمعلمين: شهر مجاني', tagline:'اللغة الإنجليزية للمرحلة الإعدادية',
    freeMonth:'الشهر المجاني', inviteTitle:'دعوة الانضمام', resetTitle:'استعادة الحساب', notFoundTitle:'الصفحة مفقودة',
    showPassword:'إظهار كلمة المرور', hidePassword:'إخفاء كلمة المرور', close:'إغلاق', closeNotice:'إغلاق التنبيه', clearSearch:'مسح البحث', filters:'فلاتر',
    results:'النتائج', achievements:'إنجازاتي', more:'المزيد', fees:'الرسوم', systemHealth:'صحة النظام', systemOk:'النظام يعمل',
    todayStudents:'طلاب اليوم في حصصك', attendanceRate:'نسبة حضور هذا الأسبوع', absentCount:'الغائبون',
    availableExams:'امتحانات متاحة لك', keepStreak:'واصل التقدم', childOverview:'متابعة ابنك في نظرة واحدة',
    platformOrgs:'طلبات بانتظار القرار', ownerFinance:'رسوم الشهر والتحصيل', taskScope:'مهامك اليوم',
    searchStudentGroup:'ابحث عن طالب أو مجموعة…', searchOrgTeacher:'ابحث عن مؤسسة أو مدرس…',
    adminToday:'المركز اليوم', scheduleToday:'جدول اليوم', tasksList:'مهامك اليوم',
    noSessionsToday:'لا حصص مجدولة اليوم', latestExam:'آخر امتحان', nextExam:'الامتحان القادم',
    averageResults:'متوسط نتائجك', noResultsYet:'لا نتائج بعد', nextClass:'الحصة القادمة',
    database:'قاعدة البيانات', failedJobs:'مهام فاشلة', queuedJobs:'مهام في الانتظار',
    healthy:'سليمة', needsReview:'تحتاج مراجعة', sessionsToday:'حصص اليوم',
    homeworkDue:'واجب يستحق اليوم', ungraded:'تسليمات تنتظر التصحيح', examsToday:'امتحانات اليوم',
    presentCount:'الحاضرون', centerActivity:'نشاط المركز', keepProgress:'أحسنت، واصل التقدم',
    noNextClass:'لا حصة قادمة مجدولة', childLatest:'أحدث ما يخص ابنك' },
  en: { home:'Home', students:'Students', groups:'Groups', attendance:'Attendance', calendar:'Calendar', exams:'Exams', homework:'Homework', lessons:'Lessons', finance:'Finance', collection:'Collection history', auditLogs:'Audit log', reports:'Reports', revision:'Revision', smart:'Smart tools', platform:'Platform', subscription:'Subscription', organizations:'Organizations', profile:'My account', notifications:'Notifications', scan:'QR scan', mcq:'MCQ editor', print:'Print sheet', import:'Bulk import', whatsapp:'WhatsApp', leaderboard:'Champions', branches:'Branches', exports:'Export & security', identity:'Identity', payments:'Payment methods', login:'Sign in', logout:'Sign out', search:'Search…', add:'Add', save:'Save', cancel:'Cancel', delete:'Delete', retry:'Retry', empty:'Nothing here yet', loading:'Loading…', offline:'You are offline; data may be stale', collected:'Collected so far', expected:'Expected', remaining:'Remaining',
    menu:'Menu', mainMenu:'Main menu', globalSearch:'Global search', myAccount:'My account', quickAdd:'Quick add', profileLink:'My profile', organization:'Organization', uiSounds:'Interface sounds', soundOn:'Sound: on', soundOff:'Sound: off', dock:'Bottom navigation',
    navCore:'Main', navManage:'Management', navPlatform:'Platform', navMore:'More',
    quickNewStudent:'New student', quickNewGroup:'New group', quickScan:'Scan attendance QR', quickNewExam:'New exam', quickNewHomework:'New homework', quickNewLesson:'New lesson',
    searchPlaceholder:'Search for a student or group…', searchMin:'Type at least two characters', searchFailed:'Search failed — try again', searchNoResults:'No results for',
    homeFinance:"This month's finance", homeTeacher:"Today's sessions", homeStudent:'Learning journey', homeParent:"Children's progress", homeCenter:'Centre management', homeAssistant:'My tasks today', backHome:'Back to home', greeting:'Hello,',
    followUpLate:'Follow up late payments', gradeLevel:'Grade', registeredChildren:'Registered children', presentToday:'Present today',
    studentFallback:'Student', unnamedChild:'Unnamed child', noChildren:'No children registered yet', currentChild:'Currently viewing', absentToday:'Absent today',
    followClasses:'Follow your sessions and grades', keepGoing:'Keep going', ready:'Ready',
    chooseChild:'Choose a child', children:'Children', studentSummary:'Student summary', sections:'Sections', latestActivity:'Latest activity',
    reportsFollow:'Progress reports', attendanceToday:"Today's attendance", myGroups:'My groups', myExams:'My exams', classSchedule:'Class schedule',
    gradesChampions:'Grades & champions', alerts:'Alerts', childrenSchedule:"Children's schedule", childrenAttendance:"Children's attendance", childrenProgress:"Children's progress",
    welcomeBack:'Welcome back', phoneOrEmail:'Phone or email', password:'Password', verifyCode:'Verification code', signingIn:'Signing in…',
    forgotPassword:'Forgot your password?', teacherFreeMonth:'Teachers: free month', tagline:'English for the preparatory stage',
    freeMonth:'Free month', inviteTitle:'Join invitation', resetTitle:'Account recovery', notFoundTitle:'Page not found',
    showPassword:'Show password', hidePassword:'Hide password', close:'Close', closeNotice:'Dismiss notice', clearSearch:'Clear search', filters:'Filters',
    results:'Results', achievements:'Achievements', more:'More', fees:'Fees', systemHealth:'System health', systemOk:'System running',
    todayStudents:"Students in today's sessions", attendanceRate:'Attendance this week', absentCount:'Absent',
    availableExams:'Exams available to you', keepStreak:'Keep going', childOverview:'Your child at a glance',
    platformOrgs:'Requests awaiting decision', ownerFinance:'Monthly fees & collection', taskScope:'Your tasks today',
    searchStudentGroup:'Search for a student or group…', searchOrgTeacher:'Search for an organization or teacher…',
    adminToday:'The centre today', scheduleToday:"Today's schedule", tasksList:'Your tasks today',
    noSessionsToday:'No sessions scheduled today', latestExam:'Latest exam', nextExam:'Next exam',
    averageResults:'Your average result', noResultsYet:'No results yet', nextClass:'Next session',
    database:'Database', failedJobs:'Failed jobs', queuedJobs:'Queued jobs',
    healthy:'Healthy', needsReview:'Needs review', sessionsToday:"Today's sessions",
    homeworkDue:'Homework due today', ungraded:'Submissions awaiting marking', examsToday:"Today's exams",
    presentCount:'Present', centerActivity:'Centre activity', keepProgress:'Well done, keep going',
    noNextClass:'No upcoming session scheduled', childLatest:"Your child's latest" },
} as const
export type Key = keyof typeof dict.ar
const Ctx = createContext<{ lang: Lang; t: (k: Key) => string; tx: (s: string) => string; toggle: () => void }>({ lang:'ar', t:k=>dict.ar[k], tx:s=>s, toggle:()=>{} })
export const useLang = () => useContext(Ctx)
export function LangProvider({ children }: { children: ReactNode }) {
  // One storage key everywhere: bb-lang (index.html boot script and
  // lib/api read the same key; be-brand-lang is the legacy fallback).
  const [lang, setLang] = useState<Lang>(() =>
    ((localStorage.getItem('bb-lang') || localStorage.getItem('be-brand-lang')) as Lang) || 'ar')
  const [enStrings, setEnStrings] = useState<Record<string, string> | null>(null)
  useEffect(() => {
    localStorage.setItem('bb-lang', lang)
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    if (lang === 'en' && !enStrings) {
      let live = true
      import('./strings-en')
        .then(m => { if (live) setEnStrings(m.default) })
        .catch(() => { /* offline first switch: Arabic fallback */ })
      return () => { live = false }
    }
  }, [lang, enStrings])
  const tx = (s: string) => (lang === 'en' && enStrings ? enStrings[s] ?? s : s)
  return <Ctx.Provider value={{ lang, t: k => dict[lang][k], tx, toggle: () => setLang(l => l==='ar'?'en':'ar') }}>{children}</Ctx.Provider>
}
