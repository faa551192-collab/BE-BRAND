import { Suspense, useState, type ReactNode } from 'react'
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
import { roleLabel, useLang } from '../lib/i18n'
import { useTheme } from '../lib/theme'
import CommandPalette from './CommandPalette'
import { SupportButton } from './SmartWidgets' // Phase 23A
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
import { api, qs } from '../lib/api'
import type { NotificationItem, Organization, Page } from '../lib/types'
import { useCallback, useEffect } from 'react'

const NAV = [
  { to: '/', labelKey: 'dashboard' as const, icon: LayoutDashboard, end: true },
  // Phase 18: the Teacher Hub. Teachers/assistants already land on it
  // at /, so this item is only for owners/admins (requiresManageOrg)
  // — otherwise the owner-teacher (Mostafa) could never reach his own
  // hub, business overview, or assistants section.
  { to: '/teacher', labelKey: 'teacherHome' as const, icon: School, requiresManageOrg: true },
  { to: '/platform', labelKey: 'platform' as const, icon: Crown, requiresSuperAdmin: true },
  { to: '/subscription', labelKey: 'mySubscription' as const, icon: CreditCard, requiresManageOrg: true },
  { to: '/organizations', labelKey: 'organizations' as const, icon: Building2, requiresManageOrg: true },
  { to: '/students', labelKey: 'students' as const, icon: Users },
  { to: '/groups', labelKey: 'groups' as const, icon: BookOpen },
  { to: '/attendance', labelKey: 'attendance' as const, icon: CalendarCheck },
  { to: '/exams', labelKey: 'exams' as const, icon: GraduationCap },
  // Phase 21C: revision studio — AI drafts, speaking tasks,
  // leaderboard settings. Students/parents never see it (sidebar
  // filter below); their revision quizzes live on their home page.
  { to: '/revision', labelKey: 'revisionStudio' as const, icon: Sparkles },
  // Phase 17 Step 7 (D-06): homework + lesson uploads. Students and
  // parents never see these items (sidebar filter below) — their
  // homework lives on their home pages.
  { to: '/homework', labelKey: 'homework' as const, icon: NotebookPen },
  { to: '/lessons', labelKey: 'lessons' as const, icon: Video },
  { to: '/finance', labelKey: 'finance' as const, icon: Wallet },
  { to: '/reports', labelKey: 'reports' as const, icon: FileText },
  { to: '/calendar', labelKey: 'calendar' as const, icon: CalendarDays }, // Phase 23A
  // Step 5: account page — student/parent only in the sidebar
  // filter below (staff reach it by URL; their settings live in
  // the org pages).
  { to: '/profile', labelKey: 'profile' as const, icon: User },
  // Phase 23B (§23.5/6/9): smart tools — staff only (students/
  // parents are filtered to dashboard/reports above).
  { to: '/smart', labelKey: 'smartTools' as const, icon: Sparkles },
] as const

/**
 * Notification bell (Phase 13, migrated to Radix DropdownMenu in H4):
 * unread count badge + a menu with the latest notifications. Each
 * notification is a menu item; marking one read keeps the menu open
 * (onSelect preventDefault). Non-critical: a failed count just hides
 * the badge; the full list lives on /notifications.
 */
function NotificationBell() {
  const { org } = useAuth()
  const { t } = useLang()
  const navigate = useNavigate()
  const [count, setCount] = useState(0)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const orgId = org?.organizationId

  const loadCount = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<{ unread_count: number }>(
        `/notifications/unread-count${qs({ organization_id: orgId })}`,
      )
      setCount(data.unread_count)
    } catch {
      // Bell is non-critical; a failed count just hides the badge.
    }
  }, [orgId])

  useEffect(() => {
    void loadCount()
    const timer = window.setInterval(() => void loadCount(), 60000)
    return () => window.clearInterval(timer)
  }, [loadCount])

  const loadItems = async () => {
    if (!orgId) return
    setLoading(true)
    try {
      const page = await api<Page<NotificationItem>>(
        `/notifications${qs({ organization_id: orgId, per_page: 10 })}`,
      )
      setItems(page.items)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  const markRead = async (id: string) => {
    if (!orgId) return
    try {
      await api(`/notifications/${id}/read${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
      })
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      )
      setCount((c) => Math.max(0, c - 1))
    } catch {
      // Non-critical; the list page still works.
    }
  }

  const markAll = async () => {
    if (!orgId) return
    try {
      await api(`/notifications/read-all${qs({ organization_id: orgId })}`, {
        method: 'POST',
      })
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
      setCount(0)
    } catch {
      // Non-critical; the list page still works.
    }
  }

  return (
    <DropdownMenu onOpenChange={(open) => open && void loadItems()}>
      <DropdownMenuTrigger asChild>
        <button
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-text hover:bg-surface-muted"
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
            onClick={() => void markAll()}
            className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-accent hover:text-accent-strong"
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
                void markRead(n.id)
              }}
            >
              <span className={`block text-sm font-semibold ${n.is_read ? 'opacity-60' : ''}`}>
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
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLang()
  const { user, org, role, canSeeFinance, canManageOrg, isTeacher, isStudent, isParent, isSuperAdmin } = useAuth()
  // Step 5: super admin with no org membership sees ONLY the
  // platform page — the teacher nav was all dead ends for them.
  const superNoOrg = isSuperAdmin && !org
  // Step 5: role-appropriate subtitle instead of «لوحة تحكم الأدمن»
  // for everyone.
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
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-lg font-extrabold text-white">
          B
        </span>
        <span>
          <span className="block text-lg font-extrabold leading-5 text-text">
            {t.appName}
          </span>
          <span className="block text-xs text-muted">{subtitle}</span>
        </span>
      </Link>
      <nav className="flex-1 space-y-1 px-3" aria-label={t.mainMenu}>
        {NAV.map((item) => {
          if (superNoOrg && item.labelKey !== 'platform') return null
          if (item.labelKey === 'profile' && !isStudent && !isParent) return null
          if (item.labelKey === 'finance' && !canSeeFinance) return null
          // Phase 14: the platform page is SUPER_ADMIN only.
          if ('requiresSuperAdmin' in item && item.requiresSuperAdmin && !isSuperAdmin) return null
          // Phase 11: member management is owner/admin only — teachers and
          // assistants never see the Organizations page (its members list
          // is OWNER/ADMIN-only in the API).
          if ('requiresManageOrg' in item && item.requiresManageOrg && !canManageOrg) return null
          // Phase 12: students and parents see ONLY their home page —
          // the admin pages are hidden from them (the backend forbids
          // them there anyway; the nav just doesn't offer what they
          // can't do). Phase 13: the Reports page is their own report,
          // so students and parents see it too.
          if (
            (isStudent || isParent) &&
            item.labelKey !== 'dashboard' &&
            item.labelKey !== 'reports' &&
            item.labelKey !== 'calendar' &&
            item.labelKey !== 'profile'
          )
            return null
          const Icon = item.icon
          // Phase 11–12: the home item is the workspace for teachers, the
          // student's own page for students, and the children page for
          // parents.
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
                `flex min-h-12 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium leading-6 transition ${
                  isActive
                    ? 'bg-accent-soft text-accent-soft-text'
                    : 'text-muted hover:bg-surface-muted'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              {label}
            </NavLink>
          )
        })}
      </nav>
      {/* Step 5: name + role label — the raw org id (bf3c5974) and
          raw role enum (STUDENT/PARENT/…) leaked here on every page. */}
      <div className="border-t border-border px-5 py-4 text-xs text-faint">
        <p className="truncate text-sm font-semibold text-text">{user?.full_name ?? '—'}</p>
        <p className="mt-0.5">{roleLabel(t, role, isSuperAdmin)}</p>
      </div>
    </div>
  )
}

/**
 * Mobile bottom nav (Phase H3): the five destinations a teacher opens
 * every day, always one thumb-tap away — no hamburger needed. Hidden on
 * desktop (lg). Students/parents get only Home + Reports, matching the
 * sidebar rules. 44px minimum touch targets (min-h-11).
 */
function BottomNav() {
  const { t } = useLang()
  const { org, canManageOrg, isTeacher, isStudent, isParent, isSuperAdmin } = useAuth()
  const superNoOrg = isSuperAdmin && !org
  const items = [
    { to: '/', labelKey: 'dashboard' as const, icon: LayoutDashboard, end: true },
    // Phase 18: Teacher Hub for owners/admins (teachers already land
    // on it at /).
    { to: '/teacher', labelKey: 'teacherHome' as const, icon: School },
    { to: '/students', labelKey: 'students' as const, icon: Users },
    { to: '/groups', labelKey: 'groups' as const, icon: BookOpen },
    { to: '/attendance', labelKey: 'attendance' as const, icon: CalendarCheck },
    { to: '/exams', labelKey: 'exams' as const, icon: GraduationCap },
    // Phase 17 Step 7: homework is a daily teacher destination.
    { to: '/homework', labelKey: 'homework' as const, icon: NotebookPen },
    { to: '/reports', labelKey: 'reports' as const, icon: FileText },
    { to: '/calendar', labelKey: 'calendar' as const, icon: CalendarDays },
    { to: '/profile', labelKey: 'profile' as const, icon: User },
    { to: '/platform', labelKey: 'platform' as const, icon: Crown },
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
    if (item.labelKey === 'teacherHome' && !canManageOrg) return false
    if (item.labelKey === 'reports') return false
    if (item.labelKey === 'students' && !canManageOrg && !isTeacher && !isSuperAdmin) return false
    return true
  })
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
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
                    : t[item.labelKey]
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
              `flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2.5 text-xs font-medium leading-4 ${
                isActive ? 'text-accent' : 'text-muted'
              }`
            }
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        )
      })}
    </nav>
  )
}

/**
 * PageTransition (Phase H4): a short fade + rise when a page opens.
 * A plain CSS animation on mount — no animation library needed for a
 * 0.2s fade (Framer Motion was measured adding ~150 kB to the main
 * bundle for this one effect, so it was removed). The
 * `prefers-reduced-motion` media query in index.css collapses the
 * animation to nothing when the user prefers reduced motion.
 */
function PageTransition({ children }: { children: ReactNode }) {
  const location = useLocation()
  return (
    <main
      key={location.pathname}
      className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-10 lg:pt-10"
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
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [orgError, setOrgError] = useState(false)

  // Phase H3: Ctrl/Cmd+K opens the command palette from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
        await api(`/attendance${qs({ organization_id: item.organizationId })}`, {
          method: 'POST',
          body: { group_id: item.groupId, session_date: item.sessionDate, records: item.records },
        })
      })
      if (sent > 0) toast.success(t.offlineSynced)
    }
    void replay()
    window.addEventListener('online', replay)
    return () => window.removeEventListener('online', replay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load the organizations the user belongs to (for the org switcher).
  // SUPER_ADMIN has no memberships: org switching is not available.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const loaded: Organization[] = []
      for (const m of user.memberships) {
        try {
          const orgData = await api<Organization>(`/organizations/${m.organization_id}`)
          loaded.push(orgData)
        } catch {
          setOrgError(true)
        }
      }
      if (!cancelled) setOrgs(loaded)
    })()
    return () => {
      cancelled = true
    }
  }, [user])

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
    <div className={`flex min-h-screen overflow-x-clip bg-background ${cinema ? 'student-cinema' : 'admin-daylight'}`}>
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
              className="absolute end-2 top-2 flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-muted"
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
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-surface/90 px-3 py-2.5 backdrop-blur sm:gap-3 sm:px-4 sm:py-3">
          <button
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-muted lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label={t.openMenu}
          >
            <Menu className="h-5 w-5" />
          </button>

          {orgs.length > 1 && org && (
            <select
              value={org.organizationId}
              onChange={(e) => setOrg(e.target.value)}
              className="min-h-12 min-w-0 max-w-56 truncate rounded-xl border border-border bg-surface px-3 py-2 text-base text-text outline-none focus:border-accent"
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
            <span className="min-w-0 truncate text-sm font-semibold text-text">{orgs[0].name}</span>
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
              onClick={() => setPaletteOpen(true)}
              className="hidden min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-2 py-2 text-sm text-muted hover:bg-surface-muted sm:flex sm:px-3"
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
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-3"
              aria-label={resolved === 'dark' ? t.lightMode : t.darkMode}
              title={resolved === 'dark' ? t.lightMode : t.darkMode}
            >
              {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            )}
            <button
              onClick={toggle}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-3"
            >
              {t.language}
            </button>
            {cinema ? (
              <Link to="/profile" className="hidden text-sm font-medium text-muted hover:text-text sm:block">
                {user?.full_name}
              </Link>
            ) : (
              <span className="hidden text-sm text-muted sm:block">{user?.full_name}</span>
            )}
            <button
              onClick={handleLogout}
              aria-label={t.logout}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-2 py-2 text-sm font-medium text-text hover:bg-surface-muted sm:px-3"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </header>

        <PageTransition>
          <ErrorBoundary title={t.errorPageTitle}>
            {/* F1: lazy-route loading shows a skeleton in the content
                area only — sidebar/header/bottom nav stay mounted. */}
            <Suspense fallback={<PageSkeleton />}>
              {children ?? <Outlet />}
            </Suspense>
          </ErrorBoundary>
        </PageTransition>
      </div>

      <BottomNav />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      {org && <SupportButton orgId={org.organizationId} />}
    </div>
  )
}
