import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bell, LogOut, Menu, Moon, Search, Sun, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fmt, preloadEnStrings, roleLabel, useLang } from '../lib/i18n'
import { OrgMark } from './OrgIdentityMark'
import { orgNameOrNeutral, useCurrentOrgIdentity } from '../lib/whiteLabel'
import { useTheme } from '../lib/theme'
import { roleIdentity } from '../lib/roleIdentity'
import { DepthAmbient, DepthMascot } from './DepthMascot'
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
import {
  NAV,
  NAV_GROUPS,
  dockItems,
  dockLabel,
  navActiveOverride,
  navIcon,
  navLabel,
  navVisible,
  useNavCtx,
  type NavItem,
} from '../lib/nav'

/**
 * Notification bell (Phase 13, migrated to Radix DropdownMenu in H4):
 * unread count badge + a menu with the latest notifications. Each
 * notification is a menu item; marking one read keeps the menu open
 * (onSelect preventDefault). A failed count hides the badge, but a
 * failed list shows error+retry in the menu — never a false
 * "no notifications"; the full list lives on /notifications.
 */
const NotificationBell = memo(function NotificationBell() {
  const { org } = useAuth()
  const { t } = useLang()
  const navigate = useNavigate()
  const onNotificationsPage = useLocation().pathname === '/notifications'
  const [open, setOpen] = useState(false)
  const orgId = org?.organizationId

  // Unread count polls every 60s (refetchInterval); a failed count
  // hides the badge (data undefined, not a fake 0). Items load when
  // the menu opens and their failure surfaces below.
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
          className={cn(
            'bb-chip relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text hover:bg-surface-muted',
            onNotificationsPage && 'bg-accent-soft text-accent-soft-text',
          )}
          aria-label={t.notifications}
          aria-current={onNotificationsPage ? 'page' : undefined}
        >
          <Bell className="h-5 w-5" />
          {count > 0 && (
            <span className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-on-danger ltr" dir="ltr">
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
        ) : itemsQ.isError ? (
          <div className="px-4 py-4 text-center">
            <p role="alert" className="text-sm font-medium text-danger-text">
              {t.unknownError}
            </p>
            <button
              onClick={() => {
                void itemsQ.refetch()
                void countQ.refetch()
              }}
              className="mt-1 inline-flex min-h-12 items-center px-3 text-sm font-semibold text-accent hover:text-accent-strong"
            >
              {t.retry}
            </button>
          </div>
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

const SidebarContent = memo(function SidebarContent({
  onNavigate,
  onClose,
  onSearch,
  closeRef,
}: {
  onNavigate?: () => void
  /** Mobile drawer only: renders the in-flow close button. It used
   *  to float absolutely over the header and cover the app name /
   *  subtitle tap area. */
  onClose?: () => void
  /** Mobile drawer only: quick search lives in the header on
   *  desktop but has no room there at 360px, so the drawer carries
   *  it on phones instead of the feature vanishing. */
  onSearch?: () => void
  closeRef?: RefObject<HTMLButtonElement>
}) {
  const { t } = useLang()
  const location = useLocation()
  const studentSection = new URLSearchParams(location.search).get('section') ?? 'overview'
  const { user, role, org } = useAuth()
  const ctx = useNavCtx()
  // Identity-leak fix (Dec 14): the shell wears the CURRENT org's
  // name/logo. Brand org and platform (no org) keep the exact
  // Be Brand mark; another teacher's shell is their own.
  const { identity } = useCurrentOrgIdentity(org?.organizationId)
  const shellName = !org
    ? t.appName
    : orgNameOrNeutral(identity, t.orgFallbackName)
  const showBrandMark = !org || identity?.is_brand_org
  const { isStudent, isParent, isTeacher, superNoOrg } = ctx
  // Group headers are a staff navigation aid; students/parents and
  // the platform-only super admin keep a short flat list whose
  // order matches the dock (home/sections first, then the rest) —
  // the parent list used to read home/calendar/reports in the
  // drawer but home/reports/calendar in the dock.
  const showGroupHeaders = !isStudent && !isParent && !superNoOrg
  const subtitle = isStudent
    ? fmt(t.appSubtitleStudent, { org: shellName })
    : isParent
      ? fmt(t.appSubtitleParent, { org: shellName })
      : superNoOrg
        ? t.appSubtitlePlatform
        : isTeacher
          ? t.appSubtitleTeacher
          : t.appSubtitle

  const renderItem = (item: NavItem) => {
    const Icon = navIcon(item, ctx)
    const override = navActiveOverride(item, ctx, location.pathname, studentSection)
    const linkClass = (isActive: boolean) =>
      cn(
        'flex min-h-12 items-center gap-3 rounded-full px-3 py-3 text-sm font-medium leading-6 transition',
        isActive
          ? 'bb-nav-active bg-accent font-bold text-on-accent'
          : 'text-muted hover:bg-surface-muted',
      )
    const inner = (isActive: boolean) => (
      <>
        <span
          aria-hidden="true"
          className={cn(
            'h-5 w-1 shrink-0 rounded-full',
            isActive ? 'bg-peach' : 'bg-transparent',
          )}
        />
        <Icon className="h-5 w-5 shrink-0" />
        <span className="min-w-0 truncate" title={navLabel(item, ctx, t)}>{navLabel(item, ctx, t)}</span>
      </>
    )
    if (override !== null) {
      return (
        <Link
          key={item.id}
          to={item.to}
          onClick={onNavigate}
          onMouseEnter={() => prefetchRoute(item.to)}
          onTouchStart={() => prefetchRoute(item.to)}
          onFocus={() => prefetchRoute(item.to)}
          aria-current={override ? 'page' : undefined}
          className={linkClass(override)}
        >
          {inner(override)}
        </Link>
      )
    }
    return (
      <NavLink
        key={item.id}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        onMouseEnter={() => prefetchRoute(item.to)}
        onTouchStart={() => prefetchRoute(item.to)}
        onFocus={() => prefetchRoute(item.to)}
        className={({ isActive }) => linkClass(isActive)}
      >
        {({ isActive }) => inner(isActive)}
      </NavLink>
    )
  }

  const flatRank = (item: NavItem): number => {
    if (item.studentSection) return item.dockOrder ?? 99
    if (item.id === 'dashboard' || item.id === 'platform') return 0
    if (item.id === 'reports') return 10
    if (item.id === 'calendar') return 11
    if (item.id === 'profile') return 12
    return 99
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 pe-3 ps-5 py-4">
        <Link
          to="/"
          onClick={onNavigate}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3"
        >
          {showBrandMark ? (
            <span className="bb-logo-disc flex h-11 w-11 shrink-0 items-center justify-center bg-peach text-lg font-extrabold text-on-peach">
              B
            </span>
          ) : (
            <OrgMark identity={identity} variant="logo" className="h-11 w-11 text-lg" />
          )}
          <span className="min-w-0">
            <span
              title={shellName}
              className="block text-lg font-extrabold leading-snug text-text [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden [overflow-wrap:anywhere]"
            >
              {shellName}
            </span>
            <span title={subtitle} className="block text-xs leading-snug text-muted [overflow-wrap:anywhere]">
              {subtitle}
            </span>
            <span className="bb-role-signature mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold leading-4">
              <span aria-hidden="true" className="bb-role-dot h-2 w-2 shrink-0 rounded-full" />
              {t[roleIdentity(role, ctx.isSuperAdmin).labelKey]}
            </span>
          </span>
        </Link>
        {onClose && (
          <button
            ref={closeRef}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-muted"
            onClick={onClose}
            aria-label={t.closeMenu}
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      {onSearch && (
        <div className="px-3 pb-2">
          <button
            onClick={onSearch}
            className="flex min-h-12 w-full items-center gap-3 rounded-full border border-border bg-surface px-4 text-sm text-muted hover:bg-surface-muted"
          >
            <Search className="h-4 w-4 shrink-0" />
            {t.quickSearch}
          </button>
        </div>
      )}
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label={t.mainMenu}>
        {showGroupHeaders ? (
          NAV_GROUPS.map((group) => {
            const items = NAV.filter(
              (item) => item.group === group.id && navVisible(item, ctx),
            )
            if (items.length === 0) return null
            return (
              <div key={group.id} className="mt-4 first:mt-1">
                <p className="px-3 pb-1.5 text-xs font-bold text-faint">
                  {t[group.labelKey]}
                </p>
                <div className="space-y-1">{items.map(renderItem)}</div>
              </div>
            )
          })
        ) : (
          <div className="mt-1 space-y-1">
            {NAV.filter((item) => navVisible(item, ctx))
              .sort((a, b) => flatRank(a) - flatRank(b))
              .map(renderItem)}
          </div>
        )}
      </nav>
      {/* Name + role label; the whole block is a ≥48px link to
          حسابي (/profile) for every role. */}
      <Link
        to="/profile"
        onClick={onNavigate}
        aria-label={t.profile}
        className={cn(
          'flex min-h-12 flex-col justify-center border-t border-border px-5 py-4 text-xs text-faint transition hover:bg-surface-muted',
          location.pathname === '/profile' && 'bg-accent-soft',
        )}
      >
        <p className="truncate text-sm font-semibold text-text">{user?.full_name ?? '—'}</p>
        <p className="mt-0.5">{roleLabel(t, role, ctx.isSuperAdmin)}</p>
      </Link>
    </div>
  )
})

/**
 * Mobile bottom nav: the destinations each role opens every day,
 * always one thumb-tap away — five at most, from the same NAV
 * definition as the drawer (see dockVisible). Labels are the short
 * dock forms so nothing truncates at 360px in Arabic or English.
 * Hidden on desktop (lg), where the sidebar is always visible.
 */
const BottomNav = memo(function BottomNav() {
  const { t } = useLang()
  const location = useLocation()
  const studentSection = new URLSearchParams(location.search).get('section') ?? 'overview'
  const ctx = useNavCtx()
  const items = dockItems(ctx)
  return (
    <nav
      className="bb-dock fixed inset-x-3 bottom-3 z-30 mb-[env(safe-area-inset-bottom)] flex items-stretch justify-around p-1.5 lg:hidden"
      aria-label={t.quickNav}
    >
      {items.map((item) => {
        const Icon = navIcon(item, ctx)
        const override = navActiveOverride(item, ctx, location.pathname, studentSection)
        const linkClass = (isActive: boolean) =>
          cn(
            'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full px-0.5 py-2 text-xs font-medium leading-4 transition',
            isActive
              ? 'bb-nav-active bg-peach text-on-peach'
              : 'text-peach-soft',
          )
        const inner = (
          <>
            <Icon className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">{dockLabel(item, ctx, t)}</span>
          </>
        )
        if (override !== null) {
          return (
            <Link
              key={item.id}
              to={item.to}
              aria-current={override ? 'page' : undefined}
              className={linkClass(override)}
            >
              {inner}
            </Link>
          )
        }
        return (
          <NavLink
            key={item.id}
            to={item.to}
            end={item.end}
            onTouchStart={() => prefetchRoute(item.to)}
            onMouseEnter={() => prefetchRoute(item.to)}
            onFocus={() => prefetchRoute(item.to)}
            className={({ isActive }) => linkClass(isActive)}
          >
            {inner}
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
  // Student sections are views of '/' via ?section=… — keying on
  // pathname alone meant switching sections had no transition at
  // all while every other navigation faded/rises. Search joins the
  // key only on '/', so filter params elsewhere never remount a page.
  const transitionKey =
    location.pathname === '/' ? `/${location.search}` : location.pathname
  return (
    <main
      key={transitionKey}
      className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 pb-52 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-32 lg:pt-10"
    >
      {children}
    </main>
  )
}

export default function Layout({ children }: { children?: ReactNode }) {
  const { t, toggle, switching: langSwitching } = useLang()
  const { resolved, toggle: toggleTheme } = useTheme()
  const { user, org, role, setOrg, logout, isStudent, isParent, isTeacher, isSuperAdmin } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuClosing, setMenuClosing] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const openMenu = useCallback(() => {
    window.clearTimeout(closeTimer.current)
    setMenuClosing(false)
    setMenuOpen(true)
  }, [])
  // Balanced motion: the drawer slides/fades out over ~200ms on
  // backdrop/Escape/close-button; navigating closes instantly so
  // the drawer never covers the destination page. Reduced-motion
  // users get the instant close everywhere.
  const closeMenu = useCallback((animate = true, returnFocus = true) => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!animate || reduced) {
      window.clearTimeout(closeTimer.current)
      setMenuClosing(false)
      setMenuOpen(false)
    } else {
      setMenuClosing(true)
      window.clearTimeout(closeTimer.current)
      closeTimer.current = window.setTimeout(() => {
        setMenuClosing(false)
        setMenuOpen(false)
      }, 200)
    }
    if (returnFocus) menuButtonRef.current?.focus()
  }, [])
  useEffect(() => {
    if (!menuOpen) return
    closeButtonRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen, closeMenu])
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

  // Role scopes (historical names, see index.css header):
  // STUDENT/PARENT get `student-cinema`, staff get `admin-daylight`.
  // Both are the same warm-light cream/peach/purple system; the
  // student scope pins light tokens even if the dark toggle is on.
  const cinema = isStudent || isParent
  // Super admin with no org: notifications are org-scoped, so the
  // bell (and /notifications) is a dead end — hide it for them only.
  const superNoOrg = isSuperAdmin && !org
  // Role identity (charter §3): distinct stable world per role,
  // applied on the shell so every screen/nav/card inherits it.
  const identity = roleIdentity(role, isSuperAdmin)
  // Portals (dialogs/dropdowns/toasts) render under <body>, outside
  // the shell: mirror the role class there so identity survives.
  useEffect(() => {
    document.body.classList.add(identity.className)
    document.body.dataset.roleIdentity = identity.key
    return () => {
      document.body.classList.remove(identity.className)
      delete document.body.dataset.roleIdentity
    }
  }, [identity])

  // Step 5: browser-tab title follows the role (was «لوحة تحكم
  // الأدمن» for student/parent/sysadmin too, from index.html).
  const { identity: titleIdentity } = useCurrentOrgIdentity(
    org?.organizationId,
  )
  useEffect(() => {
    // Identity-leak fix (Dec 14): the browser tab names the current
    // org (brand org / platform keep the Be Brand name exactly).
    const shellName = !org
      ? t.appName
      : orgNameOrNeutral(titleIdentity, t.orgFallbackName)
    const subtitle = isStudent
      ? fmt(t.appSubtitleStudent, { org: shellName })
      : isParent
        ? fmt(t.appSubtitleParent, { org: shellName })
        : isSuperAdmin && !org
          ? t.appSubtitlePlatform
          : isTeacher
            ? t.appSubtitleTeacher
            : t.appSubtitle
    document.title = `${shellName} — ${subtitle}`
  }, [t, isStudent, isParent, isTeacher, isSuperAdmin, org, titleIdentity])

  return (
    <div
      data-role-identity={identity.key}
      className={cn(
        'flex min-h-screen overflow-x-clip bg-background',
        cinema ? 'student-cinema' : 'admin-daylight',
        identity.className,
      )}
    >
      {/* 3D soul (charter §3): ambient depth + role mascot peek on
          every screen; decorative, never takes touches. */}
      <DepthAmbient />
      <span className="bb-depth-peek" aria-hidden="true">
        <DepthMascot variant={identity.key} className="h-14 w-14 sm:h-16 sm:w-16" />
      </span>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-border bg-surface lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile drawer: slides from the reading-start edge (right
          in Arabic, left in English), backdrop fades, Escape and
          backdrop tap close, focus moves in and returns to the
          menu button, page scroll locks while open. */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            aria-hidden="true"
            className={cn(
              'bb-drawer-backdrop absolute inset-0 bg-scrim',
              menuClosing && 'bb-drawer-backdrop-out',
            )}
            onClick={() => closeMenu()}
          />
          <aside
            id="mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t.mainMenu}
            onKeyDown={(e) => {
              if (e.key !== 'Tab') return
              const els = e.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,[tabindex]:not([tabindex="-1"])')
              if (!els.length) return
              const first = els[0]; const last = els[els.length - 1]
              if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
              else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
            }}
            className={cn(
              'bb-drawer-panel absolute inset-y-0 start-0 w-[min(18rem,85vw)] bg-surface shadow-xl',
              menuClosing && 'bb-drawer-panel-out',
            )}
          >
            <SidebarContent
              onNavigate={() => closeMenu(false, false)}
              onClose={() => closeMenu()}
              onSearch={() => {
                closeMenu(false, false)
                openPalette()
              }}
              closeRef={closeButtonRef}
            />
          </aside>
        </div>
      )}

      <div className="relative z-10 flex min-w-0 flex-1 flex-col lg:ps-64">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-border bg-surface/95 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-3">
          <button
            ref={menuButtonRef}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-muted lg:hidden"
            onClick={openMenu}
            aria-label={t.openMenu}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            aria-controls="mobile-drawer"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Multi-org switcher: at 360px it used to shrink to an
              unreadable sliver beside five 48px buttons; on phones
              it takes its own full-width row instead. */}
          {orgs.length > 1 && org && (
            <select
              value={org.organizationId}
              onChange={(e) => setOrg(e.target.value)}
              className="order-3 min-h-12 w-full min-w-0 bb-pill-input truncate rounded-full border border-border bg-surface px-4 py-2 text-base text-text outline-none focus:border-accent sm:order-none sm:w-auto sm:max-w-56"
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
            <span title={orgs[0].name} className="hidden min-w-0 max-w-56 truncate text-sm font-semibold text-text sm:block">{orgs[0].name}</span>
          )}
          {orgError && orgs.length === 0 && (
            <span className="min-w-0 truncate text-sm text-faint">{t.organization}</span>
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
            {!superNoOrg && <NotificationBell />}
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
              disabled={langSwitching}
              aria-busy={langSwitching || undefined}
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
