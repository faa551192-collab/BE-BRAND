import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster, toast } from 'sonner'
import { queryClient } from './lib/queryClient'
import { AuthProvider, ProtectedRoute, useAuth } from './lib/auth'
import type { ReactNode } from 'react'
import { LanguageProvider, useLang } from './lib/i18n'
import { ThemeProvider } from './lib/theme'
import Layout from './components/Layout'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Spinner } from './components/ui'
import { initUiSounds } from './lib/sounds'
import { routeImporters } from './lib/routeChunks'
import Login from './pages/Login'
import NotFound from './pages/NotFound'

/**
 * Code splitting (Phase H1): each secondary page is its own JS chunk,
 * downloaded only when the user opens that page — the first load
 * (login + landing) stays small. Role homes are lazy too (audit
 * Dec 13): eager homes put all four roles' pages in the main chunk
 * for every user; now a student never downloads TeacherHome. Login
 * stays eager: it is the first paint for signed-out users.
 * The QueryClientProvider lives here (not main.tsx) so tests rendering
 * <App /> directly also get a query client.
 */
const TeacherHome = lazy(routeImporters.teacherHome)
const StudentHome = lazy(routeImporters.studentHome)
const ParentHome = lazy(routeImporters.parentHome)
const WatchLesson = lazy(routeImporters.watchLesson)
const Organizations = lazy(routeImporters.organizations)
const Students = lazy(routeImporters.students)
const Groups = lazy(routeImporters.groups)
const Attendance = lazy(routeImporters.attendance)
const Exams = lazy(routeImporters.exams)
const Revision = lazy(routeImporters.revision)
const Homework = lazy(routeImporters.homework)
const Lessons = lazy(routeImporters.lessons)
const Finance = lazy(routeImporters.finance)
const Notifications = lazy(routeImporters.notifications)
const Reports = lazy(routeImporters.reports)
const Platform = lazy(routeImporters.platform)
const Subscription = lazy(routeImporters.subscription)
// Phase 22B (white label): the public org landing page — no login.
const OrgLanding = lazy(routeImporters.orgLanding)
const Calendar = lazy(routeImporters.calendar) // Phase 23A
// Phase 23B (§23.5/6/9): contacts import, scheduled messages, export.
const SmartTools = lazy(routeImporters.smart)
// Step 5: basic account page (student/parent nav; route for all).
const Profile = lazy(routeImporters.profile)
// Internals wave: public invite registration — no login.
const InviteRegister = lazy(routeImporters.inviteRegister)
// Money/WhatsApp polish: public reset-link landing (no login).
const ResetPassword = lazy(routeImporters.resetPassword)
// Teacher trial application (owner decision Dec 13): public /apply —
// the free month is by application + owner approval, never self-service.
const TrialApply = lazy(routeImporters.trialApply)

/** Phase 11–12: teachers/assistants land on their workspace; students on
 * their own page; parents on their children; owners/admins on the admin
 * dashboard. Phase 14: a SUPER_ADMIN lands on the platform page.
 * Dec 15 («فين ال ui»): a super admin WITH a real org membership is an
 * owner first — the membership wins the landing (same rule as
 * roleIdentity and the backend permission fix), so Mostafa sees his v7
 * owner home; /platform stays reachable from the drawer. Only a super
 * admin with NO membership lands on Platform. */
function HomeRoute() {
  const { isStudent, isParent, isSuperAdmin, org } = useAuth()
  if (isSuperAdmin && !org) return <Platform />
  if (isStudent) return <StudentHome />
  if (isParent) return <ParentHome />
  // One staff home for owner/admin/teacher/assistant (merged
  // Dashboard + TeacherHome); owner/admin finance sections are
  // gated inside TeacherHome by canManageOrg.
  return <TeacherHome />
}


/**
 * Step 5 (landing route): role guard for direct/stale URLs. A route
 * the signed-in role may not open redirects to '/' (their role home)
 * instead of rendering a permission error — e.g. a parent opening
 * /subscription, or a super admin with no org opening /students.
 * Mirrors canAccessPath in lib/auth.tsx, but reads the CURRENT org.
 */
function Guard({ path, children }: { path: string; children: ReactNode }) {
  const { org, canManageOrg, canSeeFinance, isStudent, isParent, isSuperAdmin } =
    useAuth()
  const allowed = (() => {
    if (path === '/profile') return true
    if (path === '/platform') return isSuperAdmin
    if (!org) return false // super admin, no org: platform only
    if (isStudent || isParent) {
      return (
        path === '/reports' ||
        path === '/notifications' ||
        path === '/calendar' ||
        path === '/homework' ||
        path.startsWith('/watch/')
      )
    }
    if (path === '/subscription' || path === '/organizations') return canManageOrg
    if (path === '/finance') return canSeeFinance
    return true
  })()
  if (!allowed) return <Navigate to="/" replace />
  return <>{children}</>
}

/**
 * Sonner toasts (Phase H4): "Sonner" = the toast library — small
 * transient success/error messages (top-center) instead of blocking
 * `window.alert()` calls. The Toaster lives inside LanguageProvider so
 * its direction follows the current language.
 */
/** Public lazy routes (landing/invite/reset/apply): the loading
 * spinner fills the viewport like the pages themselves, instead of
 * sitting at the top and jumping when the chunk lands. */
function PublicFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <Spinner />
    </div>
  )
}

function AppToaster() {
  const { dir, t } = useLang()
  useEffect(() => initUiSounds(), [])
  useEffect(() => {
    const onUpdate = (e: Event) => {
      const update = (e as CustomEvent<{ update: () => void }>).detail?.update
      toast(t.updateAvailable, {
        duration: Infinity,
        action: { label: t.updateNow, onClick: () => update?.() },
      })
    }
    window.addEventListener('bb-sw-update', onUpdate)
    return () => window.removeEventListener('bb-sw-update', onUpdate)
  }, [t])
  return <Toaster position="top-center" dir={dir} richColors closeButton />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <AppToaster />
          <BrowserRouter>
            <ErrorBoundary>
                <Routes>
                <Route path="/login" element={<Login />} />
                {/* Phase 22B: public org landing page — no login. */}
                <Route
                  path="/o/:slug"
                  element={
                    <Suspense fallback={<PublicFallback />}>
                      <OrgLanding />
                    </Suspense>
                  }
                />
                {/* Phase 22B: the org's own login link — same page as
                    /login?org=<slug>, reached from the landing page. */}
                <Route path="/o/:slug/login" element={<Login />} />
                {/* Public student invite link (WhatsApp): registers
                    and auto-enrolls, no account needed. */}
                <Route
                  path="/invite/:token"
                  element={
                    <Suspense fallback={<PublicFallback />}>
                      <InviteRegister />
                    </Suspense>
                  }
                />
                {/* Password-reset link landing: /reset-password?token=…
                    (delivery is step 7; see pages/ResetPassword). */}
                <Route
                  path="/reset-password"
                  element={
                    <Suspense fallback={<PublicFallback />}>
                      <ResetPassword />
                    </Suspense>
                  }
                />
                {/* Public teacher application for the free month. */}
                <Route
                  path="/apply"
                  element={
                    <Suspense fallback={<PublicFallback />}>
                      <TrialApply />
                    </Suspense>
                  }
                />
                <Route
                  element={
                    <ProtectedRoute>
                      <Layout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<HomeRoute />} />
                  {/* Legacy /teacher bookmarks land on the one staff home. */}
                  <Route path="teacher" element={<Navigate to="/" replace />} />
                  {/* Student video player (Phase 12): signed, expiring watch
                      URL with a name watermark; the backend scopes the
                      material to the caller. */}
                  <Route path="watch/:materialId" element={<Guard path="/watch/x"><WatchLesson /></Guard>} />
                  <Route path="organizations" element={<Guard path="/organizations"><Organizations /></Guard>} />
                  <Route path="students" element={<Guard path="/students"><Students /></Guard>} />
                  <Route path="groups" element={<Guard path="/groups"><Groups /></Guard>} />
                  <Route path="attendance" element={<Guard path="/attendance"><Attendance /></Guard>} />
                  <Route path="exams" element={<Guard path="/exams"><Exams /></Guard>} />
                  {/* Phase 21C: revision studio — AI drafts, speaking
                      tasks, leaderboard settings (teacher-side). */}
                  <Route path="revision" element={<Guard path="/revision"><Revision /></Guard>} />
                  {/* Phase 17 Step 7 (D-06): homework + lesson uploads. */}
                  <Route path="homework" element={<Guard path="/homework"><Homework /></Guard>} />
                  <Route path="lessons" element={<Guard path="/lessons"><Lessons /></Guard>} />
                  <Route path="finance" element={<Guard path="/finance"><Finance /></Guard>} />
                  <Route path="notifications" element={<Guard path="/notifications"><Notifications /></Guard>} />
                  <Route path="reports" element={<Guard path="/reports"><Reports /></Guard>} />
                  <Route path="calendar" element={<Guard path="/calendar"><Calendar /></Guard>} />
                  {/* Phase 23B: smart tools (staff only in nav). */}
                  <Route path="smart" element={<Guard path="/smart"><SmartTools /></Guard>} />
                  <Route path="platform" element={<Guard path="/platform"><Platform /></Guard>} />
                  <Route path="subscription" element={<Guard path="/subscription"><Subscription /></Guard>} />
                  <Route path="profile" element={<Guard path="/profile"><Profile /></Guard>} />
                </Route>
                {/* Phase D: brand 404 instead of a silent bounce home. */}
                <Route path="*" element={<NotFound />} />
                </Routes>
            </ErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
