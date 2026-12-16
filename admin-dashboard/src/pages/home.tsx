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
// Motion wiring: Home moments + role-domain Enter/Idle (there is no
// student domain in the library, so students use Home moments) +
// Finance moments on the owner's money hero.
import { HomeEnter } from '../motion/domains/home/HomeEnter'
import { HomePress } from '../motion/domains/home/HomePress'
import { HomeHighlight } from '../motion/domains/home/HomeHighlight'
import { HomeSuccess } from '../motion/domains/home/HomeSuccess'
import { HomeLoading } from '../motion/domains/home/HomeLoading'
import { HomeError } from '../motion/domains/home/HomeError'
import { HomeIdle } from '../motion/domains/home/HomeIdle'
import { HomeProgress } from '../motion/domains/home/HomeProgress'
import { TeacherEnter } from '../motion/domains/teacher/TeacherEnter'
import { TeacherIdle } from '../motion/domains/teacher/TeacherIdle'
import { ParentEnter } from '../motion/domains/parent/ParentEnter'
import { ParentIdle } from '../motion/domains/parent/ParentIdle'
import { AssistantEnter } from '../motion/domains/assistant/AssistantEnter'
import { AssistantIdle } from '../motion/domains/assistant/AssistantIdle'
import { AdminEnter } from '../motion/domains/admin/AdminEnter'
import { AdminIdle } from '../motion/domains/admin/AdminIdle'
import { FinanceHighlight } from '../motion/domains/finance/FinanceHighlight'
import { FinanceSuccess } from '../motion/domains/finance/FinanceSuccess'
import { Fade } from '../motion/primitives/Fade'
import { Shake } from '../motion/primitives/Shake'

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
  const { user, orgId, role, isOwner, isStudent, isParent, isTeacher } = useAuth()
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
  const RoleEnter = isParent ? ParentEnter : role === 'ASSISTANT' ? AssistantEnter
    : isOwner || role === 'ADMIN' ? AdminEnter : isTeacher ? TeacherEnter : HomeEnter
  const RoleIdle = isParent ? ParentIdle : role === 'ASSISTANT' ? AssistantIdle
    : isOwner || role === 'ADMIN' ? AdminIdle : isTeacher ? TeacherIdle : HomeIdle
  const HeroWrap = isOwner && pct >= 100 ? HomeSuccess : RoleEnter
  return <HomeEnter><div>
    <PageHead title={title} sub={`أهلًا ${user?.full_name ?? ''}${role ? ` · ${roleLabel(role, lang)}` : ''}`}/>
    {isOwner ? <States loading={fin.loading} error={fin.error} reload={() => void fin.reload()}
        moments={{ loading: HomeLoading, error: HomeError }}>
      <HeroWrap><HeroCard label="اتحصّل لحد دلوقتي" value={money(collected)}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <FinanceHighlight><div>
              <div className="flex items-center gap-2">المتوقع <Money piasters={expected}/></div>
              <div className="flex items-center gap-2">المتبقي <Money piasters={Math.max(0, expected - collected)}/></div>
            </div></FinanceHighlight>
            <HomeIdle className="inline-block"><Link className="btn bg-white text-ink mt-3" to="/finance">حصّل المتأخرين</Link></HomeIdle>
          </div>
          {pct >= 100
            ? <FinanceSuccess className="inline-block"><Ring pct={pct}/></FinanceSuccess>
            : <HomeProgress className="inline-block"><Ring pct={pct}/></HomeProgress>}
        </div>
      </HeroCard></HeroWrap></States>
    : <HeroWrap><HeroCard label={isStudent ? 'تقدمك' : isParent ? 'متابعة أبنائك' : 'حصصك وطلابك'}
        value={num(att.data?.present ?? me.data?.total ?? 0)}>
        <div className="flex items-center justify-between gap-3">
          <span>{isStudent || isParent ? text(me.data?.full_name ?? 'كل حاجة في مكان واحد')
            : `حاضر اليوم: ${num(att.data?.present)} · غائب: ${num(att.data?.absent)}`}</span>
          <RoleIdle className="inline-block"><Stamp>{isStudent ? 'كمّل' : 'جاهز'}</Stamp></RoleIdle>
        </div>
      </HeroCard></HeroWrap>}
    <nav className="grid grid-cols-2 gap-3 mb-6" aria-label="أقسام">
      {tiles.map(([to, label, Icon]) =>
        <HomePress key={to}><Link to={to} className="tile p-5 font-extrabold min-h-28 h-full flex flex-col justify-between">
          <Shake className="inline-block"><span aria-hidden className="h-11 w-11 rounded-full bg-ink text-white grid place-items-center"><Icon size={22} strokeWidth={2.2}/></span></Shake>
          {label}</Link></HomePress>)}
    </nav>
    {activity.length > 0 && <Fade><section aria-label="آخر النشاط">
      <HomeHighlight className="inline-block"><h2 className="text-2xl font-extrabold mb-4">آخر النشاط</h2></HomeHighlight>
      <Timeline entries={activity.map((a, i) => ({ ...a, strong: i === 0 }))}/>
    </section></Fade>}
  </div></HomeEnter>
}
