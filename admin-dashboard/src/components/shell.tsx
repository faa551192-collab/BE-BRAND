import { useDeferredValue, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { m, useReducedMotion } from '../lib/motion-lite'
import { NAV } from '../lib/nav'
import { useAuth } from '../lib/auth'
import { useLang, type Key } from '../lib/i18n'
import { useOnline } from '../lib/hooks'
import { SPRING } from './motion'
import { Avatar, Dialog, SearchCapsule } from './ui'
import { globalSearch, type SearchHit } from '../lib/endpoints'
import { roleLabel } from '../lib/format'
import { glassSearchAllowed, worldForRole } from '../design/tokens'
import {
  BarChart3, Bell, Building2, CalendarDays, CircleUserRound, ClipboardCheck,
  Crown, FilePenLine, GraduationCap, Home, Menu, MoreHorizontal,
  NotebookPen, PlayCircle, Plus, QrCode, Search, Trophy, Users, Wallet,
  type LucideIcon,
} from 'lucide-react'
import { initUiSounds, playSound, setSoundsEnabled, soundsEnabled } from '../lib/sounds'
// Motion-library wiring (initial bundle: single moments only). The
// routed <main> keeps its existing spring: PageFade is a scale-.6
// rotate pop and PageSlide a shake in the library, both too heavy
// for every navigation. DrawerIn is an infinite breathe, so it wraps
// the drawer header only; the drawer itself keeps its slide.
import { NavigationEnter } from '../motion/domains/navigation/NavigationEnter'
import { NavigationPress } from '../motion/domains/navigation/NavigationPress'
import { NavigationHighlight } from '../motion/domains/navigation/NavigationHighlight'
import { SearchPress } from '../motion/domains/search/SearchPress'
import { SearchLoading } from '../motion/domains/search/SearchLoading'
import { SearchEmpty } from '../motion/domains/search/SearchEmpty'
import { SearchHighlight } from '../motion/domains/search/SearchHighlight'
import { SearchSuccess } from '../motion/domains/search/SearchSuccess'
import { SearchError } from '../motion/domains/search/SearchError'
import { SearchIdle } from '../motion/domains/search/SearchIdle'
import { DrawerIn } from '../motion/transitions/DrawerIn'
import { Scale } from '../motion/primitives/Scale'
import { usePressFeedback } from '../motion/hooks/usePressFeedback'
import { useDirection } from '../motion/hooks/useDirection'
import { useMediaQuery } from '../motion/hooks/useMediaQuery'
import { useSoundCue } from '../motion/hooks/useSoundCue'

// Prefetch lazy route chunks on first intent (hover/touch) so the
// tap itself never waits on the network.
const PREFETCH: Record<string, () => Promise<unknown>> = {
  '/students': () => import('../pages/screens'), '/groups': () => import('../pages/screens'),
  '/exams': () => import('../pages/screens'), '/finance': () => import('../pages/screens'),
  '/attendance': () => import('../pages/attendance'), '/calendar': () => import('../pages/calendar'),
  '/platform': () => import('../pages/admin'), '/profile': () => import('../pages/admin'),
  '/leaderboard': () => import('../pages/deep'), '/identity': () => import('../pages/parity'),
}
const prefetched = new Set<string>()
export const prefetchRoute = (to: string) => {
  if (prefetched.has(to) || !PREFETCH[to]) return
  prefetched.add(to); void PREFETCH[to]().catch(() => prefetched.delete(to))
}
const QUICK: Record<string, [string, Key, LucideIcon][]> = {
  staff: [['/students', 'quickNewStudent', GraduationCap], ['/groups', 'quickNewGroup', Users],
    ['/attendance/scan', 'quickScan', QrCode], ['/exams/editor', 'quickNewExam', FilePenLine],
    ['/homework', 'quickNewHomework', NotebookPen], ['/lessons', 'quickNewLesson', PlayCircle]],
  member: [['/calendar', 'calendar', CalendarDays], ['/leaderboard', 'leaderboard', Trophy],
    ['/notifications', 'notifications', Bell], ['/profile', 'myAccount', CircleUserRound]],
}

type DockEntry = { to: string; key: Key; icon: LucideIcon } | { more: true; key: Key; icon: LucideIcon }
const DOCK: Record<string, DockEntry[]> = {
  PARENT: [
    { to: '/', key: 'home', icon: Home }, { to: '/my-results', key: 'results', icon: BarChart3 },
    { to: '/notifications', key: 'alerts', icon: Bell }, { to: '/calendar', key: 'calendar', icon: CalendarDays }],
  STUDENT: [
    { to: '/', key: 'home', icon: Home }, { to: '/calendar', key: 'classSchedule', icon: CalendarDays },
    { to: '/my-results', key: 'myExams', icon: FilePenLine }, { to: '/leaderboard', key: 'achievements', icon: Trophy }],
  TEACHER: [
    { to: '/', key: 'home', icon: Home }, { to: '/groups', key: 'groups', icon: Users },
    { to: '/attendance', key: 'attendance', icon: ClipboardCheck }, { to: '/exams', key: 'exams', icon: FilePenLine },
    { more: true, key: 'more', icon: MoreHorizontal }],
  ORGANIZATION_OWNER: [
    { to: '/', key: 'home', icon: Home }, { to: '/students', key: 'students', icon: GraduationCap },
    { to: '/finance', key: 'finance', icon: Wallet }, { to: '/reports', key: 'reports', icon: BarChart3 },
    { more: true, key: 'more', icon: MoreHorizontal }],
  ADMIN: [
    { to: '/', key: 'home', icon: Home }, { to: '/students', key: 'students', icon: GraduationCap },
    { to: '/groups', key: 'groups', icon: Users }, { to: '/organizations', key: 'organizations', icon: Building2 },
    { more: true, key: 'more', icon: MoreHorizontal }],
  ASSISTANT: [
    { to: '/', key: 'home', icon: Home }, { to: '/attendance', key: 'attendance', icon: ClipboardCheck },
    { to: '/exams', key: 'exams', icon: FilePenLine }, { to: '/notifications', key: 'notifications', icon: Bell }],
  SUPER: [
    { to: '/', key: 'home', icon: Home }, { to: '/platform', key: 'platform', icon: Crown },
    { to: '/organizations', key: 'organizations', icon: Building2 }, { to: '/notifications', key: 'alerts', icon: Bell }],
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, role, isSuper, orgId, setOrg, logout } = useAuth()
  const { t, lang, toggle } = useLang()
  const online = useOnline()
  const reduce = useReducedMotion()
  const [drawer, setDrawer] = useState(false)
  const [quick, setQuick] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [sound, setSound] = useState(soundsEnabled())
  const { sign } = useDirection()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const cue = useSoundCue(sound)
  const pressPlus = usePressFeedback(() => cue(660))
  useEffect(() => initUiSounds(), [])
  useEffect(() => { if (isDesktop) setDrawer(false) }, [isDesktop])
  const nav = useNavigate(); const { pathname } = useLocation()
  const items = NAV.filter(i => i.roles.includes(role ?? '') || (isSuper && i.roles.includes('SUPER')))
  const world = worldForRole(role, isSuper)
  const dock: DockEntry[] = DOCK[role ?? ''] ?? (isSuper ? DOCK.SUPER : DOCK.ASSISTANT)
  const staff = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT'].includes(role ?? '') || isSuper
  // INP (Fix Round 3.1): first navigation used to pay lazy-chunk
  // fetch+parse inside the tap (248/232ms headless). Prefetch the
  // dock route chunks during idle so the tap only renders. Skipped
  // on Save-Data; chunk code only, no API/data prefetch.
  const dockKey = dock.map(i => ('to' in i ? i.to : '')).join(',')
  useEffect(() => {
    const conn = (navigator as { connection?: { saveData?: boolean } }).connection
    if (conn?.saveData) return
    const routes = dockKey.split(',').filter(Boolean)
    let cancelled = false
    const run = () => { if (!cancelled) routes.forEach(to => prefetchRoute(to)) }
    const ric = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback
    const id = ric ? ric(run, { timeout: 2500 }) : window.setTimeout(run, 1200)
    return () => { cancelled = true
      const cic = (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback
      if (ric && cic) cic(id); else clearTimeout(id) }
  }, [dockKey])
  // BRAIN_SPEC_01: org selector deduped by organization_id — duplicate
  // memberships in one org must not render duplicate options.
  const orgs = user ? [...new Map(user.memberships.map(m=>[m.organization_id,m])).values()] : []
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 rounded-full px-4 min-h-12 font-bold transition-transform duration-200 ${isActive ? 'dock-on' : 'text-muted hover:bg-soft hover:text-ink'}`
  const isActivePath = (to: string) => to === '/' ? pathname === '/' : pathname.startsWith(to)
  const dockItem = (i: DockEntry) => {
    if ('more' in i) return <NavigationPress key="more"><button type="button"
      className="dock-item" aria-label={t(i.key)} onClick={() => setDrawer(true)}>
      <i.icon size={20} strokeWidth={1.5} aria-hidden/>{t(i.key)}</button></NavigationPress>
    const link = <NavigationPress><NavLink to={i.to} end={i.to === '/'}
      onPointerEnter={() => prefetchRoute(i.to)} onTouchStart={() => prefetchRoute(i.to)}
      className={({ isActive }) => `dock-item ${isActive ? 'dock-on' : ''}`}>
      <i.icon size={20} strokeWidth={1.5} aria-hidden/>{t(i.key)}
    </NavLink></NavigationPress>
    return isActivePath(i.to)
      ? <NavigationHighlight key={i.to} className="rounded-full overflow-hidden">{link}</NavigationHighlight>
      : <div key={i.to}>{link}</div>
  }
  const navList = (onPick?: () => void) => <NavigationEnter><div className="grid gap-1">
    {items.map((i, idx) => {
      const group = idx === 0 ? t('navCore') : i.to === '/finance' ? t('navManage') : i.to === '/platform' ? t('navPlatform') : i.to === '/notifications' ? t('navMore') : null
      const link = <NavLink to={i.to} end={i.to === '/'} onClick={onPick} className={linkCls}>
        <i.icon size={21} strokeWidth={1.5} aria-hidden className="shrink-0"/>{t(i.key)}</NavLink>
      const row = isActivePath(i.to)
        ? <NavigationHighlight className="rounded-full overflow-hidden">{link}</NavigationHighlight> : link
      return <div key={i.to}>{group && <div className="px-4 pt-4 pb-1 text-xs font-extrabold text-faint">{group}</div>}{row}</div>
    })}</div></NavigationEnter>
  return <div data-world={world} className="min-h-dvh" style={{ background: 'var(--w-bg)', color: 'var(--w-text)' }}>
    <a href="#main" className="sr-only focus:not-sr-only">skip</a>
    {/* BRAIN_SPEC_01 topbar: menu, brand, neutral search, org (only
        when >1 unique org), account. Sound/language/logout live in
        the account sheet, not as standalone topbar chips. */}
    <header className="app-header sticky top-0 z-40 backdrop-blur border-b border-line px-3 sm:px-4 py-2 flex items-center gap-2">
      <button className="topbar-icon lg:hidden" aria-label={t('menu')} onClick={() => setDrawer(true)}><Menu size={20} strokeWidth={1.5} aria-hidden/></button>
      <Link to="/" className="flex items-center gap-2 min-w-12 min-h-12">
        <span aria-hidden className="h-10 w-10 rounded-[12px] grid place-items-center font-bold text-lg shrink-0"
          style={{ background: 'var(--w-primary-deep)', color: 'var(--bb-white)' }}>B</span>
        <span className="leading-tight hidden min-[400px]:block">
          <span className="block font-bold brand-word" dir="ltr">BE BRAND</span>
          <span className="meta-label block" dir="ltr">IN ENGLISH</span>
        </span></Link>
      {role && <span className="status status-faint role-badge">{roleLabel(role, lang)}</span>}
      {isSuper && !role && <span className="status status-faint role-badge">{roleLabel('SUPER_ADMIN', lang)}</span>}
      <div className="flex-1"/>
      {staff && <SearchPress className="flex-none"><button className="topbar-icon" aria-label={t('globalSearch')} onClick={() => setSearchOpen(true)}><Search size={20} strokeWidth={1.5} aria-hidden/></button></SearchPress>}
      <button type="button" className="icon-badge icon-badge-solid !h-12 !w-auto px-3 gap-1 font-bold text-sm !flex flex-row items-center" aria-label={t('quickAdd')}
        onClick={() => { pressPlus(); setQuick(true) }}><Plus size={24} strokeWidth={1.5} aria-hidden/>{t('add')}</button>
      {orgs.length > 1 && <select aria-label="organization" className="input !w-auto !min-h-12 max-w-[8.5rem] truncate text-sm font-bold" value={orgId ?? ''} onChange={e => setOrg(e.target.value)}>
        {orgs.map(m => <option key={m.organization_id} value={m.organization_id}>{m.organization_name ?? roleLabel(m.role, lang)}</option>)}</select>}
      <button type="button" aria-haspopup="dialog" aria-expanded={accountOpen}
        className="flex items-center gap-2 rounded-full min-h-12 ps-1 pe-2" onClick={() => setAccountOpen(true)}>
        <span className="sr-only">{t('myAccount')}</span>
        <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={40}/>
        <span aria-hidden className="hidden md:block font-bold max-w-[10rem] truncate">{user?.full_name}</span></button>
    </header>
    {!online && <div role="alert" className="bg-ink text-white text-center font-bold py-2 px-4">{t('offline')}</div>}
    <div className="lg:flex">
      <aside className="sidebar-scroll hidden lg:block w-72 shrink-0 p-4 sticky top-[68px] h-[calc(100dvh-68px)]">
        <nav aria-label={t('mainMenu')}>{navList()}</nav>
      </aside>
      <m.main key={pathname} id="main" className="dock-clearance flex-1 max-w-3xl mx-auto w-full px-4 pt-4"
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>{children}</m.main>
    </div>
    {drawer && <div className="fixed inset-0 z-50 bg-navy/50 lg:hidden" onClick={() => setDrawer(false)}>
      <m.nav initial={reduce ? false : { x: -sign * 320 }} animate={{ x: 0 }} transition={SPRING}
        className="sidebar-scroll h-full w-80 max-w-[85vw] p-4" style={{ background: 'var(--w-surface)' }} onClick={e => e.stopPropagation()}>
        <DrawerIn><div className="flex items-center gap-3 mb-5">
          <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={56}/>
          <div><div className="font-extrabold text-xl">{user?.full_name}</div>
          <div className="text-sm text-muted font-bold">{roleLabel(role, lang)}</div></div>
        </div></DrawerIn>
        {navList(() => setDrawer(false))}
      </m.nav></div>}
    {/* Fixed positioning lives on a plain div: motion-library wrappers
        hardcode inline position:relative, which overrides the Tailwind
        `fixed` class and left the dock in flow at the document bottom
        (plus 16px RTL overflow from inset-x-4 shifting every screen). */}
    <div className="dock-wrap lg:hidden fixed inset-x-4 z-40">
    <NavigationEnter>
    <nav aria-label={t('dock')} className="dock px-2 py-2 flex items-end justify-around">
      {dock.map(dockItem)}
    </nav></NavigationEnter></div>
    <Dialog open={quick} title={t('quickAdd')} onClose={() => setQuick(false)}>
      <div className="grid grid-cols-2 gap-2.5">
        {(staff ? QUICK.staff : QUICK.member).map(([to, label, Icon]) =>
          <NavigationPress key={to}><Link to={to} onClick={() => setQuick(false)}
            className="tile p-4 font-extrabold text-[15px] leading-snug min-h-20 h-full flex flex-col justify-between gap-2">
            <Scale className="inline-block"><span aria-hidden className="icon-badge icon-badge-solid"><Icon size={20} strokeWidth={1.5}/></span></Scale>
            {t(label)}</Link></NavigationPress>)}
      </div>
    </Dialog>
    <Dialog open={accountOpen} title={t('myAccount')} onClose={() => setAccountOpen(false)}>
      <div className="flex items-center gap-3 mb-4">
        <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={52}/>
        <div className="min-w-0"><div className="font-extrabold text-lg truncate">{user?.full_name}</div>
        <div className="text-sm text-muted font-bold">{roleLabel(role, lang)}</div></div>
      </div>
      <div className="grid gap-2">
        <Link to="/profile" onClick={() => setAccountOpen(false)} className="row-card p-4 font-extrabold flex items-center gap-3 min-h-12">
          <CircleUserRound size={20} strokeWidth={1.5} aria-hidden/>{t('profileLink')}</Link>
        {orgs.length > 1 && <label className="field !mb-0"><span className="field-label">{t('organization')}</span>
          <select aria-label="organization" className="input font-bold" value={orgId ?? ''} onChange={e => setOrg(e.target.value)}>
            {orgs.map(m => <option key={m.organization_id} value={m.organization_id}>{m.organization_name ?? roleLabel(m.role, lang)}</option>)}</select></label>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`chip ${sound ? 'chip-on' : ''}`} role="switch" aria-checked={sound} aria-label={t('uiSounds')}
            onClick={() => { const on = !sound; setSound(on); setSoundsEnabled(on); if (on) playSound('success', true) }}>
            {sound ? t('soundOn') : t('soundOff')}</button>
          <button type="button" className="chip" onClick={toggle}>{lang === 'ar' ? 'EN' : 'عربي'}</button>
        </div>
        <button type="button" className="btn btn-soft w-full"
          onClick={async () => { setAccountOpen(false); await logout(); nav('/login') }}>
          {t('logout')}</button>
      </div>
    </Dialog>
    <SearchDialog open={searchOpen} orgId={orgId} glass={glassSearchAllowed(role, isSuper)} onClose={() => setSearchOpen(false)}/>
  </div>
}

function SearchDialog({ open, orgId, glass, onClose }: { open: boolean; orgId: string | null; glass?: boolean; onClose: () => void }) {
  const { t } = useLang()
  const [q, setQ] = useState(''); const dq = useDeferredValue(q); const [hits, setHits] = useState<SearchHit[]>([])
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const seq = useRef(0)
  useEffect(() => {
    if (!open || dq.trim().length < 2) { setHits([]); setFailed(false); return }
    const mine = ++seq.current; setBusy(true); setFailed(false)
    const id = setTimeout(() => {
      void globalSearch(dq.trim(), orgId)
        .then(h => { if (seq.current === mine) setHits(h) })
        .catch(() => { if (seq.current === mine) { setHits([]); setFailed(true) } })
        .finally(() => { if (seq.current === mine) setBusy(false) })
    }, 300)
    return () => clearTimeout(id)
  }, [dq, orgId, open])
  return <Dialog open={open} title={t('globalSearch')} onClose={onClose}>
    <SearchCapsule value={q} onChange={setQ} placeholder={t('searchPlaceholder')} glass={glass}/>
    <div className="mt-4 grid gap-2" aria-live="polite">
      {busy && <SearchLoading><div className="skel h-14"/></SearchLoading>}
      {!busy && q.trim().length < 2 &&
        <SearchIdle><p className="text-muted font-bold text-center py-4">{t('searchMin')}</p></SearchIdle>}
      {!busy && failed &&
        <SearchError><p role="alert" className="font-bold text-center py-4">{t('searchFailed')}</p></SearchError>}
      {!busy && !failed && q.trim().length >= 2 && hits.length === 0 &&
        <SearchEmpty><p className="text-muted font-bold text-center py-4">{t('searchNoResults')} «{q}»</p></SearchEmpty>}
      {hits.length > 0 && <SearchSuccess><div className="grid gap-2">
      {hits.map((h, i) => {
        const row = <SearchPress><Link to={h.to} onClick={onClose}
          className="row-card p-4 flex items-center gap-3">
          <Avatar name={h.title} size={44} soft/>
          <span><span className="font-extrabold block">{h.title}</span>
          <span className="text-muted text-sm font-semibold">{h.sub}</span></span></Link></SearchPress>
        return i === 0
          ? <SearchHighlight key={h.id}>{row}</SearchHighlight>
          : <div key={h.id}>{row}</div>
      })}</div></SearchSuccess>}
    </div>
  </Dialog>
}
