import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { qs } from '../lib/api'
import { money, num, roleLabel, text } from '../lib/format'
import { useLang } from '../lib/i18n'
import {
  BarChart3, Bell, CalendarDays, CircleUserRound, ClipboardCheck, FilePenLine,
  GraduationCap, Trophy, Users, Wallet, type LucideIcon,
} from 'lucide-react'
import type { Row } from '../lib/types'
import { PageHead, HeroCard, Money, Ring, States, Timeline } from '../components/ui'
import { activityFeed, type ActivityEntry } from '../lib/endpoints'
import { Stamp } from '../components/motion'

const STAFF_TILES: [string, string, LucideIcon][] = [
  ['/students', 'الطلاب', GraduationCap], ['/attendance', 'الحضور', ClipboardCheck],
  ['/exams', 'الامتحانات', FilePenLine], ['/finance', 'المالية', Wallet],
  ['/groups', 'المجموعات', Users], ['/reports', 'التقارير', BarChart3],
]
const MEMBER_TILES: [string, string, LucideIcon][] = [
  ['/calendar', 'التقويم', CalendarDays], ['/leaderboard', 'الأبطال', Trophy],
  ['/notifications', 'الإشعارات', Bell], ['/profile', 'حسابي', CircleUserRound],
]
export function Home() {
  const { user, orgId, role, isOwner, isStudent, isParent } = useAuth()
  const { lang } = useLang()
  const now = new Date()
  const fin = useApi<Row>(isOwner && orgId ? `/finance/monthly-summary${qs({ organization_id: orgId, year: now.getFullYear(), month: now.getMonth() + 1 })}` : null)
  const att = useApi<Row>(orgId && !isStudent && !isParent ? `/attendance/summary${qs({ organization_id: orgId })}` : null)
  const me = useApi<Row>(orgId && isStudent ? `/me/student${qs({ organization_id: orgId })}`
    : orgId && isParent ? `/me/children${qs({ organization_id: orgId })}` : null)
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  useEffect(() => {
    let live = true
    void activityFeed(orgId, !isStudent && !isParent).then(a => { if (live) setActivity(a) }).catch(() => {})
    return () => { live = false }
  }, [orgId, isStudent, isParent])
  const collected = Number(fin.data?.total_collected_piasters ?? fin.data?.collected_piasters ?? fin.data?.collected ?? 0)
  const expected = Number(fin.data?.total_expected_piasters ?? fin.data?.expected_piasters ?? fin.data?.expected ?? 0)
  const pct = expected > 0 ? Math.round(collected / expected * 100) : 0
  const title = isStudent ? 'رحلتك تبدأ هنا' : isParent ? 'ابنك في أمان هنا' : 'فلوس الشهر قدامك'
  const tiles = isStudent || isParent ? MEMBER_TILES : STAFF_TILES
  return <div>
    <PageHead title={title} sub={`أهلًا ${user?.full_name ?? ''}${role ? ` · ${roleLabel(role, lang)}` : ''}`}/>
    {isOwner ? <States loading={fin.loading} error={fin.error} reload={() => void fin.reload()}>
      <HeroCard label="اتحصّل لحد دلوقتي" value={money(collected)}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">المتوقع <Money piasters={expected}/></div>
            <div className="flex items-center gap-2">المتبقي <Money piasters={Math.max(0, expected - collected)}/></div>
            <Link className="btn bg-white text-ink mt-3" to="/finance">حصّل المتأخرين</Link>
          </div><Ring pct={pct}/></div>
      </HeroCard></States>
    : <HeroCard label={isStudent ? 'تقدمك' : isParent ? 'متابعة أبنائك' : 'حصصك وطلابك'}
        value={num(att.data?.present ?? me.data?.total ?? 0)}>
        <div className="flex items-center justify-between gap-3">
          <span>{isStudent || isParent ? text(me.data?.full_name ?? 'كل حاجة في مكان واحد')
            : `حاضر اليوم: ${num(att.data?.present)} · غائب: ${num(att.data?.absent)}`}</span>
          <Stamp>{isStudent ? 'كمّل' : 'جاهز'}</Stamp>
        </div>
      </HeroCard>}
    <nav className="grid grid-cols-2 gap-3 mb-6" aria-label="أقسام">
      {tiles.map(([to, label, Icon]) =>
        <Link key={to} to={to} className="tile p-5 font-extrabold min-h-28 flex flex-col justify-between">
          <span aria-hidden className="h-11 w-11 rounded-full bg-ink text-white grid place-items-center"><Icon size={22} strokeWidth={2.2}/></span>
          {label}</Link>)}
    </nav>
    {activity.length > 0 && <section aria-label="آخر النشاط">
      <h2 className="text-2xl font-extrabold mb-4">آخر النشاط</h2>
      <Timeline entries={activity.map((a, i) => ({ ...a, strong: i === 0 }))}/>
    </section>}
  </div>
}
