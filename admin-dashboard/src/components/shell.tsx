import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { m, useReducedMotion } from 'motion/react'
import { NAV } from '../lib/nav'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { useOnline } from '../lib/hooks'
import { SPRING } from './motion'
import { Avatar, Dialog, SearchCapsule } from './ui'
import { globalSearch, type SearchHit } from '../lib/endpoints'
import { roleLabel } from '../lib/format'
import {
  Bell, CalendarDays, CircleUserRound, FilePenLine, GraduationCap, Menu,
  NotebookPen, PlayCircle, Plus, QrCode, Search, Trophy, Users,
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
import { NavigationIdle } from '../motion/domains/navigation/NavigationIdle'
import { SearchPress } from '../motion/domains/search/SearchPress'
import { SearchLoading } from '../motion/domains/search/SearchLoading'
import { SearchEmpty } from '../motion/domains/search/SearchEmpty'
import { SearchHighlight } from '../motion/domains/search/SearchHighlight'
import { SearchSuccess } from '../motion/domains/search/SearchSuccess'
import { SearchError } from '../motion/domains/search/SearchError'
import { SearchIdle } from '../motion/domains/search/SearchIdle'
import { DrawerIn } from '../motion/transitions/DrawerIn'
import { Circle } from '../motion/highlighters/Circle'
import { Scale } from '../motion/primitives/Scale'
import { Marquee } from '../motion/primitives/Marquee'
import { Pulse } from '../motion/primitives/Pulse'
import { Sparkle } from '../motion/highlighters/Sparkle'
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
const QUICK: Record<string, [string, string, LucideIcon][]> = {
  staff: [['/students', 'طالب جديد', GraduationCap], ['/groups', 'مجموعة جديدة', Users],
    ['/attendance/scan', 'مسح حضور QR', QrCode], ['/exams/editor', 'امتحان جديد', FilePenLine],
    ['/homework', 'واجب جديد', NotebookPen], ['/lessons', 'درس جديد', PlayCircle]],
  member: [['/calendar', 'التقويم', CalendarDays], ['/leaderboard', 'الأبطال', Trophy],
    ['/notifications', 'الإشعارات', Bell], ['/profile', 'حسابي', CircleUserRound]],
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, role, isSuper, orgId, setOrg, logout } = useAuth()
  const { t, lang, toggle } = useLang()
  const online = useOnline()
  const reduce = useReducedMotion()
  const [drawer, setDrawer] = useState(false)
  const [quick, setQuick] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [sound, setSound] = useState(soundsEnabled())
  const { sign } = useDirection()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const cue = useSoundCue(sound)
  const pressPlus = usePressFeedback(() => cue(660))
  useEffect(() => initUiSounds(), [])
  useEffect(() => { if (isDesktop) setDrawer(false) }, [isDesktop])
  const nav = useNavigate(); const { pathname } = useLocation()
  const items = NAV.filter(i => i.roles.includes(role ?? '') || (isSuper && i.roles.includes('SUPER')))
  const dock = items.filter(i => i.dock).slice(0, 4)
  const staff = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT'].includes(role ?? '') || isSuper
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-full px-4 min-h-12 font-bold transition-transform duration-200 ${isActive ? 'bg-ink text-white' : 'text-muted hover:bg-soft hover:text-ink'}`
  const isActivePath = (to: string) => to === '/' ? pathname === '/' : pathname.startsWith(to)
  const dockItem = (i: typeof dock[number]) => {
    const link = <NavigationPress><NavLink to={i.to} end={i.to === '/'}
      onPointerEnter={() => prefetchRoute(i.to)} onTouchStart={() => prefetchRoute(i.to)}
      className={({ isActive }) => `dock-item ${isActive ? 'dock-on' : ''}`}>
      <i.icon size={22} strokeWidth={2.2} aria-hidden/>{t(i.key)}
    </NavLink></NavigationPress>
    return isActivePath(i.to)
      ? <NavigationHighlight key={i.to} className="rounded-full overflow-hidden">{link}</NavigationHighlight>
      : <div key={i.to}>{link}</div>
  }
  const navList = (onPick?: () => void) => <NavigationEnter><div className="grid gap-1">
    {items.map(i => {
      const link = <NavLink to={i.to} end={i.to === '/'} onClick={onPick} className={linkCls}>
        <i.icon size={21} strokeWidth={2.2} aria-hidden className="shrink-0"/>{t(i.key)}</NavLink>
      return isActivePath(i.to)
        ? <NavigationHighlight key={i.to} className="rounded-full overflow-hidden">{link}</NavigationHighlight>
        : <div key={i.to}>{link}</div>
    })}</div></NavigationEnter>
  return <div className="min-h-dvh bg-white">
    <a href="#main" className="sr-only focus:not-sr-only">skip</a>
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-line px-4 py-3 flex items-center gap-2">
      <button className="btn btn-soft !px-4 lg:hidden" aria-label="القائمة" onClick={() => setDrawer(true)}><Menu size={22} strokeWidth={2.3} aria-hidden/></button>
      <Link to="/" className="font-extrabold text-ink flex items-center gap-2">
        <Circle className="inline-block"><span aria-hidden className="h-9 w-9 rounded-full bg-ink text-white grid place-items-center font-black">B</span></Circle>
        <span className="!hidden sm:!inline">BE•BRAND</span></Link>
      <div className="flex-1"/>
      {staff && <SearchPress className="flex-none"><button className="filter-circle" aria-label="بحث شامل" onClick={() => setSearchOpen(true)}><Search size={21} strokeWidth={2.4} aria-hidden/></button></SearchPress>}
      {user && user.memberships.length > 1 && <select aria-label="organization" className="input !w-auto !min-h-11" value={orgId ?? ''} onChange={e => setOrg(e.target.value)}>
        {user.memberships.map(m => <option key={m.organization_id} value={m.organization_id}>{roleLabel(m.role, lang)}</option>)}</select>}
      <Sparkle className="inline-block"><button className={`chip !hidden sm:!inline-flex ${sound ? 'chip-on' : ''}`} role="switch" aria-checked={sound} aria-label="أصوات الواجهة"
        onClick={() => { const on = !sound; setSound(on); setSoundsEnabled(on); if (on) playSound('success', true) }}>
        {sound ? 'الصوت: مفعّل' : 'الصوت: مكتوم'}</button></Sparkle>
      <Marquee className="inline-block"><button className="chip" onClick={toggle}>{lang === 'ar' ? 'EN' : 'عربي'}</button></Marquee>
      <Pulse className="inline-block"><Link to="/profile" aria-label="حسابي" className="flex items-center gap-2">
        <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={40}/>
        <span className="hidden md:block font-bold">{user?.full_name}</span></Link></Pulse>
      <button className="chip" aria-label={t('logout')} onClick={async () => { await logout(); nav('/login') }}>{lang === 'ar' ? 'خروج' : 'Out'}</button>
    </header>
    {!online && <div role="alert" className="bg-ink text-white text-center font-bold py-2 px-4">{t('offline')}</div>}
    <div className="lg:flex">
      <aside className="hidden lg:block w-72 shrink-0 p-4 sticky top-[68px] h-[calc(100dvh-68px)] overflow-auto">
        <nav>{navList()}</nav>
      </aside>
      <m.main key={pathname} id="main" className="dock-clearance flex-1 max-w-3xl mx-auto w-full px-4 pt-6"
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>{children}</m.main>
    </div>
    {drawer && <div className="fixed inset-0 z-50 bg-navy/50 lg:hidden" onClick={() => setDrawer(false)}>
      <m.nav initial={reduce ? false : { x: -sign * 320 }} animate={{ x: 0 }} transition={SPRING}
        className="bg-white h-full w-80 max-w-[85vw] p-4 overflow-auto" onClick={e => e.stopPropagation()}>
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
    <div className="lg:hidden fixed bottom-4 inset-x-4 z-40">
    <NavigationEnter>
    <nav aria-label="dock" className="dock px-2 py-2 flex items-end justify-around">
      {dock.slice(0, 2).map(dockItem)}
      <NavigationPress><NavigationIdle><button className="dock-plus" aria-label="إضافة سريعة"
        onClick={() => { pressPlus(); setQuick(true) }}><Plus size={27} strokeWidth={2.4} aria-hidden/></button></NavigationIdle></NavigationPress>
      {dock.slice(2, 4).map(dockItem)}
    </nav></NavigationEnter></div>
    <Dialog open={quick} title="إضافة سريعة" onClose={() => setQuick(false)}>
      <div className="grid grid-cols-2 gap-3">
        {(staff ? QUICK.staff : QUICK.member).map(([to, label, Icon]) =>
          <NavigationPress key={to}><Link to={to} onClick={() => setQuick(false)}
            className="tile p-5 font-extrabold min-h-24 h-full flex flex-col justify-between">
            <Scale className="inline-block"><span aria-hidden className="h-11 w-11 rounded-full bg-ink text-white grid place-items-center"><Icon size={22} strokeWidth={2.2}/></span></Scale>
            {label}</Link></NavigationPress>)}
      </div>
    </Dialog>
    <SearchDialog open={searchOpen} orgId={orgId} onClose={() => setSearchOpen(false)}/>
  </div>
}

function SearchDialog({ open, orgId, onClose }: { open: boolean; orgId: string | null; onClose: () => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<SearchHit[]>([])
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const seq = useRef(0)
  useEffect(() => {
    if (!open || q.trim().length < 2) { setHits([]); setFailed(false); return }
    const mine = ++seq.current; setBusy(true); setFailed(false)
    const id = setTimeout(() => {
      void globalSearch(q.trim(), orgId)
        .then(h => { if (seq.current === mine) setHits(h) })
        .catch(() => { if (seq.current === mine) { setHits([]); setFailed(true) } })
        .finally(() => { if (seq.current === mine) setBusy(false) })
    }, 300)
    return () => clearTimeout(id)
  }, [q, orgId, open])
  return <Dialog open={open} title="بحث شامل" onClose={onClose}>
    <SearchCapsule value={q} onChange={setQ} placeholder="ابحث عن طالب أو مجموعة…"/>
    <div className="mt-4 grid gap-2" aria-live="polite">
      {busy && <SearchLoading><div className="skel h-14"/></SearchLoading>}
      {!busy && q.trim().length < 2 &&
        <SearchIdle><p className="text-muted font-bold text-center py-4">اكتب حرفين على الأقل</p></SearchIdle>}
      {!busy && failed &&
        <SearchError><p role="alert" className="font-bold text-center py-4">البحث تعثّر — جرّب تاني</p></SearchError>}
      {!busy && !failed && q.trim().length >= 2 && hits.length === 0 &&
        <SearchEmpty><p className="text-muted font-bold text-center py-4">لا نتائج لـ «{q}»</p></SearchEmpty>}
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
