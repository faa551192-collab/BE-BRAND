import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { queryClient } from './lib/queryClient'
import { AuthProvider, ProtectedRoute, useAuth } from './lib/auth'
import { LanguageProvider, useLang } from './lib/i18n'
import { ThemeProvider } from './lib/theme'
import Layout from './components/Layout'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Spinner } from './components/ui'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import TeacherHome from './pages/TeacherHome'
import StudentHome from './pages/StudentHome'
import ParentHome from './pages/ParentHome'

/**
 * Code splitting (Phase H1): each secondary page is its own JS chunk,
 * downloaded only when the user opens that page — the first load
 * (login + landing) stays small. Landing pages (Dashboard, TeacherHome,
 * StudentHome, ParentHome, Login) stay eager: they are the first paint.
 * The QueryClientProvider lives here (not main.tsx) so tests rendering
 * <App /> directly also get a query client.
 */
const WatchLesson = lazy(() => import('./pages/WatchLesson'))
const Organizations = lazy(() => import('./pages/Organizations'))
const Students = lazy(() => import('./pages/Students'))
const Groups = lazy(() => import('./pages/Groups'))
const Attendance = lazy(() => import('./pages/Attendance'))
const Exams = lazy(() => import('./pages/Exams'))
const Revision = lazy(() => import('./pages/Revision'))
const Homework = lazy(() => import('./pages/Homework'))
const Lessons = lazy(() => import('./pages/Lessons'))
const Finance = lazy(() => import('./pages/Finance'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Reports = lazy(() => import('./pages/Reports'))
const Platform = lazy(() => import('./pages/Platform'))
const Subscription = lazy(() => import('./pages/Subscription'))
// Phase 22B (white label): the public org landing page — no login.
const OrgLanding = lazy(() => import('./pages/OrgLanding'))
const Calendar = lazy(() => import('./pages/Calendar')) // Phase 23A
// Phase 23B (§23.5/6/9): contacts import, scheduled messages, export.
const SmartTools = lazy(() => import('./pages/SmartTools'))

/** Phase 11–12: teachers/assistants land on their workspace; students on
 * their own page; parents on their children; owners/admins on the admin
 * dashboard. Phase 14: a SUPER_ADMIN lands on the platform page. */
function HomeRoute() {
  const { isTeacher, isStudent, isParent, isSuperAdmin } = useAuth()
  if (isSuperAdmin) return <Platform />
  if (isStudent) return <StudentHome />
  if (isParent) return <ParentHome />
  return isTeacher ? <TeacherHome /> : <Dashboard />
}

/**
 * Sonner toasts (Phase H4): "Sonner" = the toast library — small
 * transient success/error messages (top-center) instead of blocking
 * `window.alert()` calls. The Toaster lives inside LanguageProvider so
 * its direction follows the current language.
 */
function AppToaster() {
  const { dir } = useLang()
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
              <Suspense fallback={<Spinner />}>
                <Routes>
                <Route path="/login" element={<Login />} />
                {/* Phase 22B: public org landing page — no login. */}
                <Route path="/o/:slug" element={<OrgLanding />} />
                {/* Phase 22B: the org's own login link — same page as
                    /login?org=<slug>, reached from the landing page. */}
                <Route path="/o/:slug/login" element={<Login />} />
                <Route
                  element={
                    <ProtectedRoute>
                      <Layout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<HomeRoute />} />
                  {/* Phase 18: the Teacher Hub has its own route so
                      owners/admins (who land on the Dashboard) can
                      reach it too — teachers/assistants already land
                      on it at /. */}
                  <Route path="teacher" element={<TeacherHome />} />
                  {/* Student video player (Phase 12): signed, expiring watch
                      URL with a name watermark; the backend scopes the
                      material to the caller. */}
                  <Route path="watch/:materialId" element={<WatchLesson />} />
                  <Route path="organizations" element={<Organizations />} />
                  <Route path="students" element={<Students />} />
                  <Route path="groups" element={<Groups />} />
                  <Route path="attendance" element={<Attendance />} />
                  <Route path="exams" element={<Exams />} />
                  {/* Phase 21C: revision studio — AI drafts, speaking
                      tasks, leaderboard settings (teacher-side). */}
                  <Route path="revision" element={<Revision />} />
                  {/* Phase 17 Step 7 (D-06): homework + lesson uploads. */}
                  <Route path="homework" element={<Homework />} />
                  <Route path="lessons" element={<Lessons />} />
                  <Route path="finance" element={<Finance />} />
                  <Route path="notifications" element={<Notifications />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="calendar" element={<Calendar />} />
                  {/* Phase 23B: smart tools (staff only in nav). */}
                  <Route path="smart" element={<SmartTools />} />
                  <Route path="platform" element={<Platform />} />
                  <Route path="subscription" element={<Subscription />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </Suspense>
            </ErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
