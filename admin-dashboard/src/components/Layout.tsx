import { Suspense, lazy, memo, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  BookOpen,
  Search,
  Building2,
  CalendarCheck,
  CalendarDays,
  CreditCard,
  Crown,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  School,
  Sparkles,
  Sun,
  User,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { preloadEnStrings, roleLabel, useLang } from '../lib/i18n'
import { useTheme } from '../lib/theme'
// Perf pass: shell widgets that are not first paint load lazily —
// the command palette (only on Ctrl+K / search tap), the support
// button (SmartWidgets also carries the bundled dictionary), and
// the announcements banner (renders only when announcements exist).
// Each is precached by the service worker, so they appear within
// milliseconds; none of their code is parsed on first load.
const CommandPalette = lazy(() => import('./CommandPalette'))
const SupportButton = lazy(() =>
  import('./SmartWidgets').then((m) => ({ default: m.SupportButton })),
)
const AnnouncementsBanner = lazy(() =>
  import('./GapQuickWins').then((m) => ({ default: m.AnnouncementsBanner })),
)
import { pendingAttendance, replayAttendanceQueue } from '../lib/offlineQueue'
import { saveLastRoute } from '../lib/phase23a'
import { toast } from 'sonner'
import { ErrorBoundary } from './ErrorBoundary'
import { PageSkeleton } from './ui'
import { prefetchRoute } from '../lib/routeChunks'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import {
  useBellMarkAllRead,
  useBellNotifications,
  useMarkNotificationRead,
  useMyOrganizations,
  useReplayAttendance,
  useUnreadCount,
} from '../lib/queries-student'
import { cn } from '../lib/utils'
import { useEffect, useMemo } from 'react'

const NAV = [
  { to: '/', group: 'daily' as const, labelKey: 'dashboard' as const, icon: LayoutDashboard, end: true },
  // Phase 18: the Teacher Hub. Teachers/assistants already land on it
  // at /, so this item is only for owners/admins (requiresManageOrg)
  // — otherwise the owner-teacher (Mostafa) could never reach his own
  // hub, business overview, or assistants section.
  { to: '/teacher', group: 'daily' as const, labelKey: 'teacherHome' as const, icon: School, requiresManageOrg: true },
  { to: '/platform', group: 'settings' as const, labelKey: 'platform' as const, icon: Crown, requiresSuperAdmin: true },
  { to: '/subscription', group: 'settings' as const, labelKey: 'mySubscription' as const, icon: CreditCard, requiresManageOrg: true },
  { to: '/organizations', group: 'settings' as const, labelKey: 'organizations' as const, icon: Building2, requiresManageOrg: true },
  { to: '/students', group: 'studentsMoney' as const, labelKey: 'students' as const, icon: Users },
  { to: '/groups', group: 'studentsMoney' as const, labelKey: 'groups' as const, icon: BookOpen },
  { to: '/attendance', group: 'daily' as const, labelKey: 'attendance' as const, icon: CalendarCheck },
  { to: '/exams', group: 'content' as const, labelKey: 'exams' as const, icon: GraduationCap },
  // Phase 21C: revision studio — AI drafts, speaking tasks,
  // leaderboard settings. Students/parents never see it (sidebar
  // filter below); their revision quizzes live on their home page.
  { to: '/revision', group: 'content' as const, labelKey: 'revisionStudio' as const, icon: Sparkles },
  // Phase 17 Step 7 (D-06): homework + lesson uploads. Students and
  // parents never see these items (sidebar filter below) — their
  // homework lives on their home pages.
  { to: '/homework', group: 'content' as const, labelKey: 'homework' as const, icon: NotebookPen },
  { to: '/lessons', group: 'content' as const, labelKey: 'lessons' as const, icon: Video },
  { to: '/finance', group: 'studentsMoney' as const, labelKey: 'finance' as const, icon: Wallet },
  { to: '/reports', group: 'studentsMoney' as const, labelKey: 'reports' as const, icon: FileText },
  { to: '/calendar', group: 'daily' as const, labelKey: 'calendar' as const, icon: CalendarDays }, // Phase 23A
  // Account page (حسابي) — visible to EVERY role in the sidebar
  // filter below, staff and super-admin included: it is the only
  // place to change your own password, so hiding it from staff
  // made that unreachable without typing the URL.
  { to: '/profile', group: 'settings' as const, labelKey: 'profile' as const, icon: User },
  // Phase 23B (§23.5/6/9): smart tools — staff only (students/
  // parents are filtered to dashboard/reports above).
  { to: '/smart', group: 'settings' as const, labelKey: 'smartTools' as const, icon: Sparkles },
] as const

/** Sidebar sections (internals wave): يومي / طلبة وفلوس / محتوى /
 *  إعدادات — the teacher's day, not the route table's order. */
const NAV_GROUPS = [
  { id: 'daily', labelKey: 'navGroupDaily' },
  { id: 'studentsMoney', labelKey: 'navGroupStudentsMoney' },
  { id: 'content', labelKey: 'navGroupContent' },
  { id: 'settings', labelKey: 'navGroupSettings' },
] as const

/**
 * Notification bell (Phase 13, migrated to Radix DropdownMenu in H4):
 * unread count badge + a menu with the latest notifications. Each
 * notification is a menu item; marking one read keeps the menu open
 * (onSelect preventDefault). Non-critical: a failed count just hides
 * the badge; the full list lives on /notifications.
 */
const NotificationBell = memo(function NotificationBell() {
  const { org } = useAuth()
  const { t } = useLang()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const orgId = org?.organizationId

  // Unread count polls every 60s (refetchInterval); a failed count
  // just hides the badge. Items load when the menu opens.
  const countQ = useUnreadCount(orgId)
  const count = countQ.data ?? 0
  const itemsQ = useBellNotifications(orgId, open)
  const items = itemsQ.data ?? []
  const loading = open && itemsQ.isPending
  const markOne = useMarkNotificationRead(orgId)
  const markAllM = useBellMarkAllRead(orgId)

  const markRead = (id: string) => {
    if (!orgId) return
    markOne.mutate(id) // non-critical; the list page still works
  }

  const markAll = () => {
    if (!orgId) return
    markAllM.mutate()
  }

  return (
    <DropdownMenu onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          className="bb-chip relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text hover:bg-surface-muted"
          aria-label={t.notifications}
        >
          <Bell className="h-5 w-5" />
          {count > 0 && (
            <span className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ltr" dir="ltr">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80 max-w-[calc(100vw-2rem)]" align="end">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>{t.notifications}</span>
          <button
            onClick={markAll}
            className="inline-flex min-h-12 items-center px-2 text-xs font-semibold text-accent hover:text-accent-strong"
          >
            {t.markAllRead}
          </button>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {loading ? (
          <p className="px-4 py-6 text-center text-sm text-faint">{t.loading}</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-faint">{t.noNotifications}</p>
        ) : (
          items.map((n) => (
            <DropdownMenuItem
              key={n.id}
              className="flex-col items-start gap-0.5 py-3"
              onSelect={(e) => {
                // Keep the menu open after marking one read.
                e.preventDefault()
                markRead(n.id)
              }}
            >
              <span className={cn('block text-sm font-semibold', n.is_read && 'opacity-60')}>
                {n.title}
              </span>
              <span className="block text-xs text-muted">{n.body}</span>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="justify-center font-medium text-accent"
          onSelect={() => navigate('/notifications')}
        >
          {t.viewAll}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
})

const SidebarContent = memo(function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLang()
  const { user, org, role, canSeeFinance, canManageOrg, isTeacher, isStudent, isParent, isSuperAdmin } = useAuth()
  // Step 5: super admin with no org membership sees ONLY the
  // platform page — the teacher nav was all dead ends for them.
  const superNoOrg = isSuperAdmin && !org
  // Step 5: role-appropriate subtitle instead of «لوحة تحكم الأدمن»
  // for everyone.
  // Same visibility rules as before grouping (Phase 11-14/Step 5),
  // except profile (حسابي), which every role sees — including the
  // super-admin with no org, who otherwise had no way to reach
  // change-password. Finance needs canSeeFinance; manage-org items
  // are OWNER/ADMIN only; students/parents see home+reports+
  // calendar+profile only.
  const navVisible = (item: (typeof NAV)[number]): boolean => {
    if (superNoOrg && item.labelKey !== 'platform' && item.labelKey !== 'profile')
      return false
    if (item.labelKey === 'finance' && !canSeeFinance) return false
    if ('requiresSuperAdmin' in item && item.requiresSuperAdmin && !isSuperAdmin)
      return false
    if ('requiresManageOrg' in item && item.requiresManageOrg && !canManageOrg)
      return false
    if (
      (isStudent || isParent) &&
      item.labelKey !== 'dashboard' &&
      item.labelKey !== 'reports' &&
      item.labelKey !== 'calendar' &&
      item.labelKey !== 'profile'
    )
      return false
    return true
  }
  // Group headers are a staff navigation aid; students/parents and
  // the platform-only super admin keep a short flat list.
  const showGroupHeaders = !isStudent && !isParent && !superNoOrg
  const subtitle = isStudent
    ? t.appSubtitleStudent
    : isParent
      ? t.appSubtitleParent
      : superNoOrg
        ? t.appSubtitlePlatform
        : isTeacher
          ? t.appSubtitleTeacher
          : t.appSubtitle
  return (
    <div className="flex h-full flex-col">
      <Link to="/" onClick={onNavigate} className="flex min-h-12 items-center gap-3 px-5 py-5">
        <span className="bb-logo-disc flex h-11 w-11 items-center justify-center text-lg font-extrabold text-[#38315a]" style={{background:"#f0c18d"}}>
          B
        </span>
        <span>
          <span className="block text-lg font-extrabold leading-5 text-text">
            {t.appName}
          </span>
          <span className="block text-xs text-muted">{subtitle}</span>
        </span>
      </Link>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label={t.mainMenu}>
        {NAV_GROUPS.map((group) => {
          const items = NAV.filter(
            (item) => item.group === group.id && navVisible(item),
          )
          if (items.length === 0) return null
          return (
            <div key={group.id} className="mt-4 first:mt-1">
              {showGroupHeaders && (
                <p className="px-3 pb-1.5 text-xs font-bold text-faint">
                  {t[group.labelKey]}
                </p>
              )}
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon
                  const label =
                    item.labelKey === 'dashboard'
                      ? isStudent
                        ? t.studentHome
                        : isParent
                          ? t.parentHome
                          : isTeacher
                            ? t.teacherHome
                            : t[item.labelKey]
                      : t[item.labelKey]
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={'end' in item && item.end}
                      onClick={onNavigate}
                      onMouseEnter={() => prefetchRoute(item.to)}
                      onTouchStart={() => prefetchRoute(item.to)}
                      onFocus={() => prefetchRoute(item.to)}
                      className={({ isActive }) =>
                        cn(
                          'flex min-h-12 items-center gap-3 rounded-full px-3 py-3 text-sm font-medium leading-6 transition',
                          isActive
                            ? 'bb-nav-active bg-accent-soft text-accent-soft-text'
                            : 'text-muted hover:bg-surface-muted',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-5 w-1 shrink-0 rounded-full',
                              isActive ? 'bg-accent' : 'bg-transparent',
                            )}
                          />
                          <Icon className="h-5 w-5 shrink-0" />
                          {label}
                        </>
                      )}
                    </NavLink>
                  )
                })}
              </div>
            </div>
          )
        })}
      </nav>
      {/* Step 5: name + role label — the raw org id (bf3c5974) and
          raw role enum (STUDENT/PARENT/…) leaked here on every page.
          The whole block is a ≥48px link to حسابي (/profile) for
          every role, so the account page is one obvious tap away. */}
      <Link
        to="/profile"
        onClick={onNavigate}
        aria-label={t.profile}
        className="flex min-h-12 flex-col justify-center border-t border-border px-5 py-4 text-xs text-faint transition hover:bg-surface-muted"
      >
        <p className="truncate text-sm font-semibold text-text">{user?.full_name ?? '—'}</p>
        <p className="mt-0.5">{roleLabel(t, role, isSuperAdmin)}</p>
      </Link>
    </div>
  )
})

/**
 * Mobile bottom nav (Phase H3): the five destinations a teacher opens
 * every day, always one thumb-tap away — no hamburger needed. Hidden on
 * desktop (lg). Students/parents get only Home + Reports, matching the
 * sidebar rules. 44px minimum touch targets (min-h-11).
 */
const BottomNav = memo(function BottomNav() {
  const { t } = useLang()
  const { org, canManageOrg, isTeacher, isStudent, isParent, isSuperAdmin } = useAuth()
  const superNoOrg = isSuperAdmin && !org
  const items = [
    { to: '/', group: 'daily' as const, labelKey: 'dashboard' as const, icon: LayoutDashboard, end: true },
    // Phase 18: Teacher Hub for owners/admins (teachers already land
    // on it at /).
    { to: '/teacher', group: 'daily' as const, labelKey: 'teacherHome' as const, icon: School },
    { to: '/students', group: 'studentsMoney' as const, labelKey: 'students' as const, icon: Users },
    { to: '/groups', group: 'studentsMoney' as const, labelKey: 'groups' as const, icon: BookOpen },
    { to: '/attendance', group: 'daily' as const, labelKey: 'attendance' as const, icon: CalendarCheck },
    { to: '/exams', group: 'content' as const, labelKey: 'exams' as const, icon: GraduationCap },
    // Phase 17 Step 7: homework is a daily teacher destination.
    { to: '/homework', group: 'content' as const, labelKey: 'homework' as const, icon: NotebookPen },
    { to: '/reports', group: 'studentsMoney' as const, labelKey: 'reports' as const, icon: FileText },
    { to: '/calendar', group: 'daily' as const, labelKey: 'calendar' as const, icon: CalendarDays },
    { to: '/profile', group: 'settings' as const, labelKey: 'profile' as const, icon: User },
    { to: '/platform', group: 'settings' as const, labelKey: 'platform' as const, icon: Crown },
  ].filter((item) => {
    if (superNoOrg) return item.labelKey === 'platform'
    if (item.labelKey === 'platform') return false
    if (isStudent || isParent) {
      return (
        item.labelKey === 'dashboard' ||
        item.labelKey === 'reports' ||
        item.labelKey === 'calendar' ||
        item.labelKey === 'profile'
      )
    }
    if (item.labelKey === 'calendar' || item.labelKey === 'profile') return false
    // Visual layer (screenshot review): the dock carries FIVE
    // destinations max (owner reference rule) — with seven, every
    // Arabic label truncated at 360px. Teacher hub + homework stay
    // one tap away in the sidebar/menu; the daily five remain
    // (dashboard/students/groups/attendance/exams).
    if (item.labelKey === 'teacherHome' || item.labelKey === 'homework') return false
    if (item.labelKey === 'reports') return false
    if (item.labelKey === 'students' && !canManageOrg && !isTeacher && !isSuperAdmin) return false
    return true
  })
  return (
    <nav
      className="bb-dock fixed inset-x-3 bottom-3 z-30 mb-[env(safe-area-inset-bottom)] flex items-stretch justify-around p-1.5 lg:hidden"
      aria-label={t.quickNav}
    >
      {items.map((item) => {
        const Icon = item.icon
        // Mobile (360px): the longest bottom-nav label was "الامتحانات
        // والدرجات" — it crowded the row and got cut off. The short
        // label is used here only; the sidebar keeps the full label.
        const label =
          item.labelKey === 'exams'
            ? t.examsShort
            : item.labelKey === 'dashboard'
              ? isStudent
                ? t.studentHome
                : isParent
                  ? t.parentHome
                  : isTeacher
                    ? t.teacherHome
                    : t.dashboardShort
              : t[item.labelKey]
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={'end' in item && item.end}
            onTouchStart={() => prefetchRoute(item.to)}
            onMouseEnter={() => prefetchRoute(item.to)}
            onFocus={() => prefetchRoute(item.to)}
            className={({ isActive }) =>
              cn(
                'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full px-1 py-2 text-xs font-medium leading-4 transition',
                isActive
                  ? 'bb-nav-active bg-accent-soft text-accent-soft-text'
                  : 'text-muted',
              )
            }
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        )
      })}
    </nav>
  )
})

/**
 * PageTransition (Phase H4): a short fade + rise when a page opens.
 * A plain CSS animation on mount — no animation library needed for a
 * 0.2s fade (Framer Motion was measured adding ~150 kB to the main
 * bundle for this one effect, so it was removed). The
 * `prefers-reduced-motion` media query in index.css collapses the
 * animation to nothing when the user prefers reduced motion.
 */
/** The routed page, memoized: opening the mobile menu or the
 *  command palette changes Layout state, and without this the whole
 *  page (e.g. TeacherHome's lists) rerendered on every such tap.
 *  Outlet still rerenders on navigation via router context. */
const MemoOutlet = memo(function MemoOutlet() {
  return <Outlet />
})

function PageTransition({ children }: { children: ReactNode }) {
  const location = useLocation()
  return (
    <main
      key={location.pathname}
      className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 pb-32 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-10 lg:pt-10"
    >
      {children}
    </main>
  )
}

export default function Layout({ children }: { children?: ReactNode }) {
  const { t, toggle } = useLang()
  const { resolved, toggle: toggleTheme } = useTheme()
  const { user, org, setOrg, logout, isStudent, isParent, isTeacher, isSuperAdmin } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteMounted, setPaletteMounted] = useState(false)
  const openPalette = () => {
    setPaletteMounted(true)
    setPaletteOpen(true)
  }
  const membershipOrgIds = useMemo(
    () => user?.memberships.map((m) => m.organization_id) ?? [],
    [user],
  )
  const orgsQ = useMyOrganizations(membershipOrgIds)
  const orgs = orgsQ.data?.orgs ?? []
  const orgError = orgsQ.data?.failed ?? false
  const replayM = useReplayAttendance()

  // Phase H3: Ctrl/Cmd+K opens the command palette from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!paletteOpen) openPalette()
        else setPaletteOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOpen])

  // Phase 23A: remember last route (continue where you left off) +
  // replay offline attendance queue on reconnect.
  const location = useLocation()
  useEffect(() => {
    if (user) saveLastRoute(user.id, location.pathname)
  }, [user, location.pathname])
  useEffect(() => {
    const replay = async () => {
      const pending = await pendingAttendance()
      if (pending.length === 0) return
      const { sent } = await replayAttendanceQueue(async (item) => {
        await replayM.mutateAsync(item)
      })
      if (sent > 0) toast.success(t.offlineSynced)
    }
    void replay()
    window.addEventListener('online', replay)
    return () => window.removeEventListener('online', replay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Organizations for the org switcher come from useMyOrganizations
  // above (SUPER_ADMIN has no memberships: no switching).

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  // Student cinema (redesign): STUDENT/PARENT roles live in the dark
  // cinematic world — the `student-cinema` token scope flips the whole
  // shell (sidebar, header, bottom nav, pages) to near-black + Be
  // Brand red. Admin/teacher roles get the Swiss Daylight scope
  // (Phase 20B: cream + red + roomier spacing, see index.css).
  const cinema = isStudent || isParent

  // Step 5: browser-tab title follows the role (was «لوحة تحكم
  // الأدمن» for student/parent/sysadmin too, from index.html).
  useEffect(() => {
    const subtitle = isStudent
      ? t.appSubtitleStudent
      : isParent
        ? t.appSubtitleParent
        : isSuperAdmin && !org
          ? t.appSubtitlePlatform
          : isTeacher
            ? t.appSubtitleTeacher
            : t.appSubtitle
    document.title = `${t.appName} — ${subtitle}`
  }, [t, isStudent, isParent, isTeacher, isSuperAdmin, org])

  return (
    <div className={cn('flex min-h-screen overflow-x-clip bg-background', cinema ? 'student-cinema' : 'admin-daylight')}>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-border bg-surface lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute inset-y-0 start-0 w-64 bg-surface shadow-xl">
            <button
              className="absolute end-2 top-2 flex h-12 w-12 items-center justify-center rounded-full text-muted hover:bg-surface-muted"
              onClick={() => setMenuOpen(false)}
              aria-label={t.closeMenu}
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:ps-64">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-surface/95 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <button
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-muted lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label={t.openMenu}
          >
            <Menu className="h-5 w-5" />
          </button>

          {orgs.length > 1 && org && (
            <select
              value={org.organizationId}
              onChange={(e) => setOrg(e.target.value)}
              className="min-h-12 min-w-0 bb-pill-input max-w-56 truncate rounded-full border border-border bg-surface px-4 py-2 text-base text-text outline-none focus:border-accent"
              aria-label={t.organization}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          {orgs.length === 1 && (
            // Visual layer (screenshot review): at 360px the org
            // name + five 48px header buttons overflowed and cut
            // the logout button off-screen. The name lives in the
            // sidebar/menu on phones; header keeps it from sm up.
            <span className="hidden min-w-0 truncate text-sm font-semibold text-text sm:block">{orgs[0].name}</span>
          )}
          {orgError && orgs.length === 0 && (
            <span className="text-sm text-faint">{t.organization}</span>
          )}

          {/* Mobile (360px): this row used to overflow — hamburger +
              search + bell + theme + language + full "تسجيل الخروج"
              text was wider than the viewport, so the whole page
              scrolled sideways. On mobile the logout is icon-only
              (aria-label keeps the name), the buttons use compact
              padding, and min-w-0 lets the row shrink instead of
              forcing overflow. Desktop is unchanged. */}
          <div className="ms-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              onClick={openPalette}
              className="hidden min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 bb-chip rounded-full border border-border bg-surface px-2 py-2 text-sm text-muted hover:bg-surface-muted sm:flex sm:px-3"
              aria-label={t.quickSearchHint}
            >
              <Search className="h-4 w-4" />
              <span className="hidden text-xs md:block">{t.quickSearch}</span>{' '}
              <kbd className="hidden rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted md:block">
                Ctrl K
              </kbd>
            </button>
            <NotificationBell />
            {/* Step 5: student/parent live in the fixed cinematic
                identity — a theme toggle there flipped its label
                but the page stayed black. Staff keep the toggle. */}
            {!cinema && (
            <button
              onClick={toggleTheme}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center bb-chip rounded-full border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-4"
              aria-label={resolved === 'dark' ? t.lightMode : t.darkMode}
              title={resolved === 'dark' ? t.lightMode : t.darkMode}
            >
              {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            )}
            <button
              onClick={toggle}
              onMouseEnter={preloadEnStrings}
              onFocus={preloadEnStrings}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center bb-chip rounded-full border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-4"
            >
              {t.language}
            </button>
            {/* Header name links to حسابي (/profile) for every role
                (was student/parent only, plain text for staff). */}
            <Link
              to="/profile"
              aria-label={t.profile}
              className="hidden min-h-12 items-center rounded-full px-3 text-sm font-medium text-muted transition hover:bg-surface-muted hover:text-text sm:flex"
            >
              {user?.full_name}
            </Link>
            <button
              onClick={handleLogout}
              aria-label={t.logout}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 bb-chip rounded-full border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-4"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </header>

        <PageTransition>
          {/* Gap wave: platform announcements reach orgs (GET
              /announcements/active); dismissible per browser. */}
          <Suspense fallback={null}>
            <AnnouncementsBanner />
          </Suspense>
          <ErrorBoundary title={t.errorPageTitle}>
            {/* F1: lazy-route loading shows a skeleton in the content
                area only — sidebar/header/bottom nav stay mounted. */}
            <Suspense fallback={<PageSkeleton />}>
              {children ?? <MemoOutlet />}
            </Suspense>
          </ErrorBoundary>
        </PageTransition>
      </div>

      <BottomNav />
      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      )}
      {org && (
        <Suspense fallback={null}>
          <SupportButton orgId={org.organizationId} />
        </Suspense>
      )}
    </div>
  )
}
