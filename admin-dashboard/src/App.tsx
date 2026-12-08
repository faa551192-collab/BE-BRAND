import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, ProtectedRoute, useAuth } from './lib/auth'
import { LanguageProvider } from './lib/i18n'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import TeacherHome from './pages/TeacherHome'
import Organizations from './pages/Organizations'
import Students from './pages/Students'
import Groups from './pages/Groups'
import Attendance from './pages/Attendance'
import Exams from './pages/Exams'
import Finance from './pages/Finance'

/** Phase 11: teachers/assistants land on their workspace; owners/admins on the admin dashboard. */
function HomeRoute() {
  const { isTeacher } = useAuth()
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
              <Route path="organizations" element={<Organizations />} />
              <Route path="students" element={<Students />} />
              <Route path="groups" element={<Groups />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="exams" element={<Exams />} />
              <Route path="finance" element={<Finance />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  )
}
