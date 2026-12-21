import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { qs } from '../lib/api'
import { childrenRows, date, gradeLabel, money, nameOr, num, roleLabel } from '../lib/format'
import { useLang, type Key } from '../lib/i18n'
import { glassSearchAllowed } from '../design/tokens'
import {
  BarChart3, Bell, Building2, CalendarDays, CircleCheck, CircleUserRound, ClipboardCheck,
  Crown, Database, FilePenLine, GraduationCap, NotebookPen, Search, TriangleAlert, Trophy, Users,
  Wallet, type LucideIcon,
} from 'lucide-react'
import type { Row } from '../lib/types'
import { PageHead, HeroCard, IconBadge, Money, Percent, Ring, States, StatusChip, Timeline } from '../components/ui'
import { activityFeed, calendarEvents, type ActivityEntry, type CalEvent } from '../lib/endpoints'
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

// Batch F Wave 1: 7 roles -> 4 visual worlds. Finance amounts/tile
// are owner-only — never admin, assistant, teacher, student, parent
// (parent/student see only their own fee via activity, as before).
const OWNER_TILES: [string, Key, LucideIcon][] = [
  ['/finance', 'homeFinance', Wallet], ['/students', 'students', GraduationCap],
  ['/reports', 'reportsFollow', BarChart3], ['/attendance', 'attendanceToday', ClipboardCheck],
  ['/groups', 'groups', Users], ['/exams', 'exams', FilePenLine],
]
const ADMIN_TILES: [string, Key, LucideIcon][] = [
  ['/students', 'students', GraduationCap], ['/groups', 'groups', Users],
  ['/organizations', 'organizations', Building2], ['/attendance', 'attendanceToday', ClipboardCheck],
  ['/exams', 'exams', FilePenLine], ['/reports', 'reportsFollow', BarChart3],
]
const TEACHER_TILES: [string, Key, LucideIcon][] = [
  ['/attendance', 'attendanceToday', ClipboardCheck], ['/groups', 'myGroups', Users],
  ['/calendar', 'homeTeacher', CalendarDays], ['/exams', 'myExams', FilePenLine],
]
const ASSISTANT_TILES: [string, Key, LucideIcon][] = [
  ['/attendance', 'attendanceToday', ClipboardCheck], ['/exams', 'exams', FilePenLine],
  ['/homework', 'homework', NotebookPen], ['/notifications', 'notifications', Bell],
]
const STUDENT_TILES: [string, Key, LucideIcon][] = [
  ['/calendar', 'classSchedule', CalendarDays], ['/my-results', 'gradesChampions', Trophy],
  ['/notifications', 'alerts', Bell], ['/profile', 'profile', CircleUserRound],
]
const PARENT_TILES: [string, Key, LucideIcon][] = [
  ['/calendar', 'childrenSchedule', CalendarDays], ['/notifications', 'childrenAttendance', Bell],
  ['/my-results', 'childrenProgress', Trophy], ['/profile', 'profile', CircleUserRound],
]
const SUPER_TILES: [string, Key, LucideIcon][] = [
  ['/platform', 'platform', Crown], ['/organizations', 'organizations', Building2],
  ['/notifications', 'alerts', Bell], ['/profile', 'profile', CircleUserRound],
]

const isPureSuperEarly = (role: string | null, isSuper: boolean) => isSuper && !role

interface ContentRow { icon: LucideIcon; title: string; sub?: string; trailing?: React.ReactNode }
function ContentCard({ title, rows, empty }: { title: string; rows: ContentRow[]; empty: string }) {
  return <section aria-label={title} className="card-dna p-4 mb-4">
    <h2 className="font-bold text-lg mb-3">{title}</h2>
    {rows.length === 0
      ? <p className="text-muted font-semibold">{empty}</p>
      : <div className="grid gap-2">{rows.map((r, i) =>
          <div key={i} className="row-dna px-4 py-3 flex items-center gap-2 min-h-14">
            <IconBadge icon={r.icon}/>
            <span className="flex-1 min-w-0">
              <span className="font-bold block truncate" dir="auto">{r.title}</span>
              {r.sub && <span className="text-muted font-semibold text-sm block truncate" dir="auto">{r.sub}</span>}
            </span>
            {r.trailing}
          </div>)}</div>}
  </section>
}

export function Home() {
  const { user, orgId, role, isOwner, isStudent, isParent, isTeacher, isSuper, canFinance } = useAuth()
  const [childId, setChildId] = useState<string | null>(null)
  const { lang, t, tx } = useLang()
  const now = new Date()
  const trials = useApi<{ total: number }>((isSuper && !role) ? '/platform/trial-applications?per_page=1' : null)
  const fin = useApi<Row>(isOwner && orgId ? `/finance/monthly-summary${qs({ organization_id: orgId, year: now.getFullYear(), month: now.getMonth() + 1 })}` : null)
  const att = useApi<{ items: Row[] }>(orgId && !isStudent && !isParent ? `/attendance/summary${qs({ organization_id: orgId })}` : null)
  const me = useApi<Row>(orgId && isStudent ? `/me/student${qs({ organization_id: orgId })}`
    : orgId && isParent ? `/me/children${qs({ organization_id: orgId })}` : null)
  const myExams = useApi<{ items: Row[] }>(orgId && isStudent
    ? `/exams${qs({ organization_id: orgId, per_page: 10 })}` : null)
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  useEffect(() => {
    let live = true
    // C1: payment events are owner-only (backend + UI filter).
    void activityFeed(orgId, !isStudent && !isParent, isOwner || isStudent || isParent)
      .then(a => { if (live) setActivity(a) }).catch(() => {})
    return () => { live = false }
  }, [orgId, isStudent, isParent, isOwner])
  // C5 content cards bind to real endpoints (named in evidence):
  // staff schedule/tasks <- GET /smart/today; SUPER health <-
  // GET /platform/system-health; student/parent results <-
  // GET /students/{id}/results; parent next session <-
  // GET /smart/calendar.
  const today = useApi<Row>(orgId && !isStudent && !isParent && !isPureSuperEarly(role, isSuper)
    ? `/smart/today${qs({ organization_id: orgId })}` : null)
  const health = useApi<Row>(isSuper && !role ? '/platform/system-health' : null)
  const childrenEarly: Row[] = isParent ? childrenRows<Row>(me.data) : []
  const childEarly = childrenEarly.find(c => String(c.id) === childId) ?? childrenEarly[0]
  const resultStudentId = isStudent && me.data?.id ? String(me.data.id)
    : isParent && childEarly?.id ? String(childEarly.id) : null
  const results = useApi<{ items: Row[] }>(orgId && resultStudentId
    ? `/students/${resultStudentId}/results${qs({ organization_id: orgId, per_page: 10 })}` : null)
  const [calEvents, setCalEvents] = useState<CalEvent[]>([])
  useEffect(() => {
    if (!orgId || !isParent) return
    let live = true
    void calendarEvents(orgId, now.getFullYear(), now.getMonth() + 1)
      .then(e => { if (live) setCalEvents(e) }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, isParent])
  const collected = Number(fin.data?.total_collected_piasters ?? fin.data?.collected_piasters ?? fin.data?.collected ?? 0)
  const expected = Number(fin.data?.total_expected_piasters ?? fin.data?.expected_piasters ?? fin.data?.expected ?? 0)
  const pct = expected > 0 ? Math.round(collected / expected * 100) : 0
  // /attendance/summary returns per-student rows; totals are derived.
  const present = (att.data?.items ?? []).reduce((n, r) => n + Number(r.present ?? 0), 0)
  const absent = (att.data?.items ?? []).reduce((n, r) => n + Number(r.absent ?? 0), 0)
  const attPct = present + absent > 0 ? Math.round(present / (present + absent) * 100) : 0
  const isPureTeacher = role === 'TEACHER'
  const isPureSuper = isSuper && !role
  const title = isStudent ? t('homeStudent') : isParent ? t('homeParent')
    : isOwner ? t('homeFinance') : isPureTeacher ? t('homeTeacher')
    : role === 'ASSISTANT' ? t('homeAssistant') : t('homeCenter')
  const tiles = (isPureSuper ? SUPER_TILES
    : isStudent ? STUDENT_TILES : isParent ? PARENT_TILES
    : isPureTeacher ? TEACHER_TILES : role === 'ASSISTANT' ? ASSISTANT_TILES
    : isOwner ? OWNER_TILES : ADMIN_TILES)
    .filter(([to]) => to !== '/finance' || canFinance)
  const children: Row[] = isParent ? childrenRows<Row>(me.data) : []
  const child = children.find(c => String(c.id) === childId) ?? children[0]
  const RoleEnter = isParent ? ParentEnter : role === 'ASSISTANT' ? AssistantEnter
    : isOwner || role === 'ADMIN' ? AdminEnter : isTeacher ? TeacherEnter : HomeEnter
  const RoleIdle = isParent ? ParentIdle : role === 'ASSISTANT' ? AssistantIdle
    : isOwner || role === 'ADMIN' ? AdminIdle : isTeacher ? TeacherIdle : HomeIdle
  const HeroWrap = isOwner && pct >= 100 ? HomeSuccess : RoleEnter
  const glass = glassSearchAllowed(role, isSuper)
  const todayItems = (today.data?.items as Row[] | undefined) ?? []
  const todayCounts = (today.data?.counts as Row | undefined) ?? {}
  const sessionRows: ContentRow[] = todayItems.filter(i => i.kind === 'session').slice(0, 3)
    .map(i => ({ icon: CalendarDays, title: nameOr(i.title, t('sessionsToday')),
      sub: typeof i.time === 'string' && i.time ? i.time.slice(0, 5) : undefined }))
  const taskRows: ContentRow[] = [
    ...sessionRows,
    ...todayItems.filter(i => i.kind === 'exam').slice(0, 2)
      .map(i => ({ icon: FilePenLine, title: nameOr(i.title, t('examsToday')), sub: t('examsToday') })),
    ...todayItems.filter(i => i.kind === 'homework_due').slice(0, 2)
      .map(i => ({ icon: NotebookPen, title: nameOr(i.title, t('homeworkDue')), sub: t('homeworkDue') })),
    ...(Number(todayCounts.ungraded ?? 0) > 0
      ? [{ icon: ClipboardCheck, title: t('ungraded'),
           trailing: <span className="font-bold">{num(Number(todayCounts.ungraded))}</span> }] : []),
  ]
  const resultRows = results.data?.items ?? []
  const latestResult = resultRows[0]
  const avgPct = resultRows.length
    ? Math.round(resultRows.reduce((n, r) => n + Number(r.percentage ?? 0), 0) / resultRows.length) : null
  const todayIso = now.toISOString().slice(0, 10)
  const nextSession = calEvents.filter(e => e.kind === 'session' && e.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  const nextExam = (myExams.data?.items ?? [])
    .filter(e => !e.exam_date || String(e.exam_date).slice(0, 10) >= todayIso)[0]
    ?? (myExams.data?.items ?? [])[0]
  const jobs = (health.data?.jobs as Row | undefined) ?? {}
  const healthRows: ContentRow[] = health.data ? [
    { icon: Database, title: t('database'),
      trailing: <span className={`status ${health.data.database_ok ? 'status-success' : 'status-error'}`}>
        {health.data.database_ok ? t('healthy') : t('needsReview')}</span> },
    { icon: TriangleAlert, title: t('failedJobs'),
      trailing: <span className="font-bold">{num(Number(jobs.failed_count ?? 0))}</span> },
    { icon: CircleCheck, title: t('queuedJobs'),
      trailing: <span className="font-bold">{num(Number(jobs.queued_count ?? 0) + Number(jobs.running_count ?? 0))}</span> },
  ] : []
  return <HomeEnter><div>
    <PageHead title={title} sub={[user?.full_name ? `${t('greeting')} ${user.full_name}` : '',
      role ? roleLabel(role, lang) : isPureSuper ? roleLabel('SUPER_ADMIN', lang) : '']
      .filter(Boolean).join(' · ') || undefined}/>
    {glass && <button type="button" className="glass-search w-full min-h-[52px] px-5 mb-4 flex items-center gap-2 text-start font-semibold"
      style={{ color: 'var(--w-muted)' }}
      onClick={() => window.dispatchEvent(new Event('bb-open-search'))}>
      <Search size={20} strokeWidth={1.5} aria-hidden/>
      {isPureSuper ? t('searchOrgTeacher') : t('searchStudentGroup')}</button>}
    {isOwner ? <States loading={fin.loading} error={fin.errorObj ?? fin.error} reload={() => void fin.reload()}
        skeleton="hero" moments={{ loading: HomeLoading, error: HomeError }}>
      <HeroWrap><HeroCard label={t('collected')} value={money(collected, lang)} badge={t('ownerFinance')}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <FinanceHighlight><div>
              <div className="flex items-center gap-2">{t('expected')} <Money piasters={expected}/></div>
              <div className="flex items-center gap-2">{t('remaining')} <Money piasters={Math.max(0, expected - collected)}/></div>
            </div></FinanceHighlight>
            <HomeIdle className="inline-block"><Link className="btn mt-3" to="/finance"
              style={{ background: 'var(--bb-white)', color: 'var(--w-primary-deep)' }}>{t('followUpLate')}</Link></HomeIdle>
          </div>
          {pct >= 100
            ? <FinanceSuccess className="inline-block"><Ring pct={pct}/></FinanceSuccess>
            : <HomeProgress className="inline-block"><Ring pct={pct}/></HomeProgress>}
        </div>
      </HeroCard></HeroWrap></States>
    : isPureSuper ? <HeroWrap><HeroCard label={t('platformOrgs')}
        value={num(trials.data?.total ?? 0)} badge={t('systemHealth')}>
        <div className="flex items-center justify-between gap-3">
          <span>{t('database')}</span>
          <span className={`status ${health.data?.database_ok ? 'status-success' : 'status-warning'}`}>
            {health.data ? (health.data.database_ok ? t('healthy') : t('needsReview')) : t('loading')}</span>
        </div>
      </HeroCard></HeroWrap>
    : <HeroWrap><HeroCard
        label={isStudent ? t('availableExams')
          : isParent ? t('latestExam')
          : role === 'ADMIN' ? t('adminToday')
          : role === 'ASSISTANT' ? t('taskScope') : t('todayStudents')}
        value={isStudent ? num(myExams.data?.items.length ?? 0)
          : isParent ? (latestResult
              ? `${num(latestResult.marks)} / ${num(latestResult.total_marks)}` : t('noResultsYet'))
          : role === 'ASSISTANT' ? num(taskRows.length) : num(present)}
        badge={isStudent ? gradeLabel(me.data?.grade_level, lang) || t('studentFallback')
          : isParent ? (child ? gradeLabel(child.grade_level, lang) || t('ready') : t('ready'))
          : undefined}>
        <div className="flex items-center justify-between gap-3">
          <span>{isStudent ? t('followClasses')
            : isParent ? (latestResult ? nameOr(latestResult.exam_title, t('latestExam')) : t('childLatest'))
            : role === 'ASSISTANT'
              ? <>{t('sessionsToday')}: {num(Number(todayCounts.sessions ?? 0))} · {t('examsToday')}: {num(Number(todayCounts.exams ?? 0))}</>
              : <span className="flex flex-wrap gap-x-2"><span className="whitespace-nowrap">{t('attendanceRate')}: <Percent value={attPct}/></span><span className="whitespace-nowrap">· {t('absentCount')}: {num(absent)}</span></span>}</span>
          {!isStudent && !isParent && role !== 'ASSISTANT' && <RoleIdle className="inline-block"><span className="status" style={{
            background: 'color-mix(in oklch, var(--bb-white) 18%, transparent)', color: 'var(--bb-white)',
          }}><Percent value={attPct}/></span></RoleIdle>}
          {isParent && latestResult && <span className="status" style={{
            background: 'color-mix(in oklch, var(--bb-white) 18%, transparent)', color: 'var(--bb-white)',
          }}><Percent value={Number(latestResult.percentage ?? 0)}/></span>}
        </div>
      </HeroCard></HeroWrap>}
    {isParent && children.length > 1 &&
      <section aria-label={t('chooseChild')} className="card-dna p-4 mb-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('children')}>
          {children.map(c => {
            const on = child != null && String(c.id) === String(child.id)
            return <button key={String(c.id)} type="button" aria-pressed={on}
              onClick={() => setChildId(String(c.id))}
              className={`chip !min-h-12 ${on ? 'chip-on' : ''}`}>
              {nameOr(c.full_name, t('unnamedChild'))}</button>
          })}
        </div>
      </section>}
    {isParent && <ContentCard title={t('childOverview')} empty={t('noResultsYet')} rows={[
      ...(latestResult ? [{ icon: FilePenLine, title: nameOr(latestResult.exam_title, t('latestExam')),
        sub: t('latestExam'),
        trailing: <span className="font-bold"><Percent value={Number(latestResult.percentage ?? 0)}/></span> }] : []),
      { icon: CalendarDays, title: nextSession ? nameOr(nextSession.title, t('nextClass')) : t('noNextClass'),
        sub: nextSession ? [date(nextSession.date), nextSession.time].filter(Boolean).join(' · ') : t('nextClass') },
      ...(child?.fee_status && child.fee_status !== 'none' ? [{ icon: Wallet, title: t('fees'),
        sub: child.fee_remaining_piasters != null
          ? `${tx('المتبقي')} ${money(child.fee_remaining_piasters, lang)}` : undefined,
        trailing: <StatusChip value={child.fee_status}/> }]
        : [{ icon: GraduationCap, title: gradeLabel(child?.grade_level, lang) || t('gradeLevel'),
             sub: t('gradeLevel') }]),
    ]}/>}
    {isStudent && <ContentCard title={t('averageResults')} empty={t('noResultsYet')} rows={[
      ...(avgPct !== null ? [{ icon: Trophy, title: t('averageResults'),
        sub: t('keepProgress'), trailing: <span className="font-bold"><Percent value={avgPct}/></span> }] : []),
      ...(latestResult ? [{ icon: FilePenLine, title: nameOr(latestResult.exam_title, t('latestExam')),
        sub: t('latestExam'),
        trailing: <bdi dir="ltr" className="font-bold">{num(latestResult.marks)} / {num(latestResult.total_marks)}</bdi> }] : []),
      ...(nextExam ? [{ icon: CalendarDays, title: nameOr(nextExam.title, t('nextExam')),
        sub: nextExam.exam_date ? date(nextExam.exam_date) : t('nextExam') }] : []),
    ]}/>}
    {isStudent && (myExams.data?.items.length ?? 0) > 0 &&
      <section aria-label={tx('امتحاناتي')} className="card-dna p-4 mb-4">
        <h2 className="font-bold text-lg mb-3">{tx('امتحاناتي')}</h2>
        <div className="grid gap-2">
          {myExams.data!.items.slice(0, 5).map(ex =>
            <Link key={String(ex.id)} to={`/exams/${String(ex.id)}/take`}
              className="row-dna px-4 py-3 flex items-center gap-2">
              <IconBadge icon={FilePenLine}/>
              <span className="font-bold truncate flex-1" dir="auto">{nameOr(ex.title, tx('امتحاناتي'))}</span>
              <span className="chip chip-on flex-none">{tx('أداء الامتحان')}</span>
            </Link>)}
        </div>
      </section>}
    {(isPureTeacher || isOwner) &&
      <ContentCard title={t('scheduleToday')} empty={t('noSessionsToday')} rows={sessionRows}/>}
    {role === 'ADMIN' &&
      <ContentCard title={t('centerActivity')} empty={t('noSessionsToday')} rows={[
        { icon: Users, title: t('presentCount'), sub: t('attendanceRate'),
          trailing: <bdi dir="ltr" className="font-bold">{num(present)} · <Percent value={attPct}/></bdi> },
        ...taskRows.slice(0, 3),
      ]}/>}
    {role === 'ASSISTANT' &&
      <ContentCard title={t('tasksList')} empty={t('noSessionsToday')} rows={taskRows}/>}
    {isPureSuper &&
      <ContentCard title={t('systemHealth')} empty={t('loading')} rows={healthRows}/>}
    <nav className="grid grid-cols-2 gap-3 mb-4" aria-label={t('sections')}>
      {tiles.map(([to, label, Icon]) =>
        <HomePress key={to}><Link to={to} className="card-dna p-4 font-bold min-h-20 h-full flex flex-col justify-between gap-2">
          <IconBadge icon={Icon}/>{t(label)}</Link></HomePress>)}
    </nav>
    {activity.length > 0 && <Fade><section aria-label={t('latestActivity')} className="card-dna p-4 scroll-mb-[calc(var(--dock-total)+24px)]">
      <HomeHighlight className="inline-block"><h2 className="text-2xl font-bold mb-4">{t('latestActivity')}</h2></HomeHighlight>
      <Timeline entries={activity.map((a, i) => ({ ...a, strong: i === 0 }))}/>
    </section></Fade>}
  </div></HomeEnter>
}
