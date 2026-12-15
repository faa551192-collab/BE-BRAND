import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
export type Lang = 'ar'|'en'
const dict = {
  ar: { home:'الرئيسية', students:'الطلاب', groups:'المجموعات', attendance:'الحضور', calendar:'التقويم', exams:'الامتحانات', homework:'الواجب', lessons:'الدروس', finance:'المالية', reports:'التقارير', revision:'المراجعة', smart:'أدوات ذكية', platform:'المنصة', subscription:'اشتراكي', organizations:'المنظمات', profile:'حسابي', notifications:'الإشعارات', scan:'مسح QR', mcq:'محرر الأسئلة', print:'كشف الطباعة', import:'استيراد الطلاب', whatsapp:'واتساب', leaderboard:'الأبطال', branches:'الفروع', exports:'التصدير والأمان', identity:'الهوية', payments:'طرق الدفع', login:'تسجيل الدخول', logout:'تسجيل الخروج', search:'بحث…', add:'إضافة', save:'حفظ', cancel:'إلغاء', delete:'حذف', retry:'حاول تاني', empty:'لا توجد بيانات بعد', loading:'جاري التحميل…', offline:'أنت غير متصل — البيانات المعروضة قد لا تكون محدثة', collected:'اتحصّل لحد دلوقتي', expected:'المتوقع', remaining:'المتبقي' },
  en: { home:'Home', students:'Students', groups:'Groups', attendance:'Attendance', calendar:'Calendar', exams:'Exams', homework:'Homework', lessons:'Lessons', finance:'Finance', reports:'Reports', revision:'Revision', smart:'Smart tools', platform:'Platform', subscription:'Subscription', organizations:'Organizations', profile:'My account', notifications:'Notifications', scan:'QR scan', mcq:'MCQ editor', print:'Print sheet', import:'Bulk import', whatsapp:'WhatsApp', leaderboard:'Champions', branches:'Branches', exports:'Export & security', identity:'Identity', payments:'Payment methods', login:'Sign in', logout:'Sign out', search:'Search…', add:'Add', save:'Save', cancel:'Cancel', delete:'Delete', retry:'Retry', empty:'Nothing here yet', loading:'Loading…', offline:'You are offline — data may be stale', collected:'Collected so far', expected:'Expected', remaining:'Remaining' },
} as const
export type Key = keyof typeof dict.ar
const Ctx = createContext<{ lang: Lang; t: (k: Key) => string; toggle: () => void }>({ lang:'ar', t:k=>dict.ar[k], toggle:()=>{} })
export const useLang = () => useContext(Ctx)
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('bb-lang') as Lang) || 'ar')
  useEffect(() => {
    localStorage.setItem('bb-lang', lang)
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])
  return <Ctx.Provider value={{ lang, t: k => dict[lang][k], toggle: () => setLang(l => l==='ar'?'en':'ar') }}>{children}</Ctx.Provider>
}
