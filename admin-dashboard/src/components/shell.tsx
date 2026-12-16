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
  useEffect(() => initUiSounds(), [])
  const nav = useNavigate(); const { pathname } = useLocation()
  const items = NAV.filter(i => i.roles.includes(role ?? '') || (isSuper && i.roles.includes('SUPER')))
  const dock = items.filter(i => i.dock).slice(0, 4)
  const staff = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT'].includes(role ?? '') || isSuper
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-full px-4 min-h-12 font-bold transition-transform duration-200 ${isActive ? 'bg-ink text-white' : 'text-muted hover:bg-soft hover:text-ink'}`
  const dockItem = (i: typeof dock[number]) =>
    <NavLink key={i.to} to={i.to} end={i.to === '/'}
      onPointerEnter={() => prefetchRoute(i.to)} onTouchStart={() => prefetchRoute(i.to)}
      className={({ isActive }) => `dock-item ${isActive ? 'dock-on' : ''}`}>
      <i.icon size={22} strokeWidth={2.2} aria-hidden/>{t(i.key)}
    </NavLink>
  return <div className="min-h-dvh bg-white">
    <a href="#main" className="sr-only focus:not-sr-only">skip</a>
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-line px-4 py-3 flex items-center gap-2">
      <button className="btn btn-soft !px-4 lg:hidden" aria-label="القائمة" onClick={() => setDrawer(true)}><Menu size={22} strokeWidth={2.3} aria-hidden/></button>
      <Link to="/" className="font-extrabold text-ink flex items-center gap-2">
        <span aria-hidden className="h-9 w-9 rounded-full bg-ink text-white grid place-items-center font-black">B</span>
        <span className="!hidden sm:!inline">BE•BRAND</span></Link>
      <div className="flex-1"/>
      {staff && <button className="filter-circle" aria-label="بحث شامل" onClick={() => setSearchOpen(true)}><Search size={21} strokeWidth={2.4} aria-hidden/></button>}
      {user && user.memberships.length > 1 && <select aria-label="organization" className="input !w-auto !min-h-11" value={orgId ?? ''} onChange={e => setOrg(e.target.value)}>
        {user.memberships.map(m => <option key={m.organization_id} value={m.organization_id}>{roleLabel(m.role, lang)}</option>)}</select>}
      <button className={`chip !hidden sm:!inline-flex ${sound ? 'chip-on' : ''}`} role="switch" aria-checked={sound} aria-label="أصوات الواجهة"
        onClick={() => { const on = !sound; setSound(on); setSoundsEnabled(on); if (on) playSound('success', true) }}>
        {sound ? 'الصوت: مفعّل' : 'الصوت: مكتوم'}</button>
      <button className="chip" onClick={toggle}>{lang === 'ar' ? 'EN' : 'عربي'}</button>
      <Link to="/profile" aria-label="حسابي" className="flex items-center gap-2">
        <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={40}/>
        <span className="hidden md:block font-bold">{user?.full_name}</span></Link>
      <button className="chip" aria-label={t('logout')} onClick={async () => { await logout(); nav('/login') }}>{lang === 'ar' ? 'خروج' : 'Out'}</button>
    </header>
    {!online && <div role="alert" className="bg-ink text-white text-center font-bold py-2 px-4">{t('offline')}</div>}
    <div className="lg:flex">
      <aside className="hidden lg:block w-72 shrink-0 p-4 sticky top-[68px] h-[calc(100dvh-68px)] overflow-auto">
        <nav className="grid gap-1">{items.map(i =>
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className={linkCls}>
            <i.icon size={21} strokeWidth={2.2} aria-hidden className="shrink-0"/>{t(i.key)}</NavLink>)}</nav>
      </aside>
      <m.main key={pathname} id="main" className="dock-clearance flex-1 max-w-3xl mx-auto w-full px-4 pt-6"
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>{children}</m.main>
    </div>
    {drawer && <div className="fixed inset-0 z-50 bg-navy/50 lg:hidden" onClick={() => setDrawer(false)}>
      <m.nav initial={reduce ? false : { x: lang === 'ar' ? 320 : -320 }} animate={{ x: 0 }} transition={SPRING}
        className="bg-white h-full w-80 max-w-[85vw] p-4 overflow-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3 mb-5">
          <Avatar name={user?.full_name} src={(user as { avatar_url?: unknown } | null)?.avatar_url} size={56}/>
          <div><div className="font-extrabold text-xl">{user?.full_name}</div>
          <div className="text-sm text-muted font-bold">{roleLabel(role, lang)}</div></div>
        </div>
        <div className="grid gap-1">{items.map(i =>
          <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={() => setDrawer(false)} className={linkCls}>
            <i.icon size={21} strokeWidth={2.2} aria-hidden className="shrink-0"/>{t(i.key)}</NavLink>)}</div>
      </m.nav></div>}
    <nav aria-label="dock" className="dock lg:hidden fixed bottom-4 inset-x-4 z-40 px-2 py-2 flex items-end justify-around">
      {dock.slice(0, 2).map(dockItem)}
      <button className="dock-plus" aria-label="إضافة سريعة" onClick={() => setQuick(true)}><Plus size={27} strokeWidth={2.4} aria-hidden/></button>
      {dock.slice(2, 4).map(dockItem)}
    </nav>
    <Dialog open={quick} title="إضافة سريعة" onClose={() => setQuick(false)}>
      <div className="grid grid-cols-2 gap-3">
        {(staff ? QUICK.staff : QUICK.member).map(([to, label, Icon]) =>
          <Link key={to} to={to} onClick={() => setQuick(false)}
            className="tile p-5 font-extrabold min-h-24 flex flex-col justify-between">
            <span aria-hidden className="h-11 w-11 rounded-full bg-ink text-white grid place-items-center"><Icon size={22} strokeWidth={2.2}/></span>
            {label}</Link>)}
      </div>
    </Dialog>
    <SearchDialog open={searchOpen} orgId={orgId} onClose={() => setSearchOpen(false)}/>
  </div>
}

function SearchDialog({ open, orgId, onClose }: { open: boolean; orgId: string | null; onClose: () => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<SearchHit[]>([])
  const [busy, setBusy] = useState(false); const seq = useRef(0)
  useEffect(() => {
    if (!open || q.trim().length < 2) { setHits([]); return }
    const mine = ++seq.current; setBusy(true)
    const id = setTimeout(() => {
      void globalSearch(q.trim(), orgId)
        .then(h => { if (seq.current === mine) setHits(h) })
        .catch(() => { if (seq.current === mine) setHits([]) })
        .finally(() => { if (seq.current === mine) setBusy(false) })
    }, 300)
    return () => clearTimeout(id)
  }, [q, orgId, open])
  return <Dialog open={open} title="بحث شامل" onClose={onClose}>
    <SearchCapsule value={q} onChange={setQ} placeholder="ابحث عن طالب أو مجموعة…"/>
    <div className="mt-4 grid gap-2" aria-live="polite">
      {busy && <div className="skel h-14"/>}
      {!busy && q.trim().length >= 2 && hits.length === 0 &&
        <p className="text-muted font-bold text-center py-4">لا نتائج لـ «{q}»</p>}
      {hits.map(h => <Link key={h.id} to={h.to} onClick={onClose}
        className="row-card p-4 flex items-center gap-3">
        <Avatar name={h.title} size={44} soft/>
        <span><span className="font-extrabold block">{h.title}</span>
        <span className="text-muted text-sm font-semibold">{h.sub}</span></span></Link>)}
    </div>
  </Dialog>
}
