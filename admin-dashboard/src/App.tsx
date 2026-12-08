import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, ProtectedRoute, useAuth } from './lib/auth'
import { LanguageProvider } from './lib/i18n'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import TeacherHome from './pages/TeacherHome'
import StudentHome from './pages/StudentHome'
import ParentHome from './pages/ParentHome'
import WatchLesson from './pages/WatchLesson'
import Organizations from './pages/Organizations'
import Students from './pages/Students'
import Groups from './pages/Groups'
import Attendance from './pages/Attendance'
import Exams from './pages/Exams'
import Finance from './pages/Finance'
import Notifications from './pages/Notifications'
import Reports from './pages/Reports'
import Platform from './pages/Platform'
import Subscription from './pages/Subscription'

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

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<HomeRoute />} />
              {/* Student video player (Phase 12): signed, expiring watch
                  URL with a name watermark; the backend scopes the
                  material to the caller. */}
              <Route path="watch/:materialId" element={<WatchLesson />} />
              <Route path="organizations" element={<Organizations />} />
              <Route path="students" element={<Students />} />
              <Route path="groups" element={<Groups />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="exams" element={<Exams />} />
              <Route path="finance" element={<Finance />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="reports" element={<Reports />} />
              <Route path="platform" element={<Platform />} />
              <Route path="subscription" element={<Subscription />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  )
}
