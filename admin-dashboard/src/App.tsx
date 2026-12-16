import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { LazyMotion, domAnimation } from 'motion/react'
import { LangProvider } from './lib/i18n'
import { AuthProvider, useAuth } from './lib/auth'
import { Shell } from './components/shell'
import { States, PageSkeleton } from './components/ui'
import { Home } from './pages/home'
import * as P from './pages/public'
// Lazy route chunks: first paint ships shell + home + public only;
// every other screen loads on demand (prefetched on dock intent).
const S = {
  Students: lazy(() => import('./pages/screens').then(m => ({ default: m.Students }))),
  Groups: lazy(() => import('./pages/screens').then(m => ({ default: m.Groups }))),
  Exams: lazy(() => import('./pages/screens').then(m => ({ default: m.Exams }))),
  Homework: lazy(() => import('./pages/screens').then(m => ({ default: m.Homework }))),
  Lessons: lazy(() => import('./pages/screens').then(m => ({ default: m.Lessons }))),
  Finance: lazy(() => import('./pages/screens').then(m => ({ default: m.Finance }))),
  Reports: lazy(() => import('./pages/screens').then(m => ({ default: m.Reports }))),
  Revision: lazy(() => import('./pages/screens').then(m => ({ default: m.Revision }))),
  Smart: lazy(() => import('./pages/screens').then(m => ({ default: m.Smart }))),
  Organizations: lazy(() => import('./pages/screens').then(m => ({ default: m.Organizations }))),
  Notifications: lazy(() => import('./pages/screens').then(m => ({ default: m.Notifications }))),
}
const A = {
  Platform: lazy(() => import('./pages/admin').then(m => ({ default: m.Platform }))),
  Subscription: lazy(() => import('./pages/admin').then(m => ({ default: m.Subscription }))),
  Organizations: lazy(() => import('./pages/admin').then(m => ({ default: m.Organizations }))),
  Profile: lazy(() => import('./pages/admin').then(m => ({ default: m.Profile }))),
}
const D = {
  QrScan: lazy(() => import('./pages/deep').then(m => ({ default: m.QrScan }))),
  McqEditor: lazy(() => import('./pages/deep').then(m => ({ default: m.McqEditor }))),
  PrintSheets: lazy(() => import('./pages/deep').then(m => ({ default: m.PrintSheets }))),
  BulkImport: lazy(() => import('./pages/deep').then(m => ({ default: m.BulkImport }))),
  WhatsAppSettings: lazy(() => import('./pages/deep').then(m => ({ default: m.WhatsAppSettings }))),
  Leaderboard: lazy(() => import('./pages/deep').then(m => ({ default: m.Leaderboard }))),
  Branches: lazy(() => import('./pages/deep').then(m => ({ default: m.Branches }))),
  ExportsSecurity: lazy(() => import('./pages/deep').then(m => ({ default: m.ExportsSecurity }))),
}
const R = {
  ExamTake: lazy(() => import('./pages/parity').then(m => ({ default: m.ExamTake }))),
  IdentityEditor: lazy(() => import('./pages/parity').then(m => ({ default: m.IdentityEditor }))),
  PaymentMethods: lazy(() => import('./pages/parity').then(m => ({ default: m.PaymentMethods }))),
}
const Attendance = lazy(() => import('./pages/attendance').then(m => ({ default: m.Attendance })))
const Calendar = lazy(() => import('./pages/calendar').then(m => ({ default: m.Calendar })))
function Guard({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loading, authError, retry, role, isSuper } = useAuth()
  if (loading) return <main className="p-6 max-w-md mx-auto"><States loading error={null} reload={retry}><></></States></main>
  if (authError && !user) return <main className="p-6 max-w-md mx-auto"><States loading={false} error={authError} reload={retry}><></></States></main>
  if (!user) return <Navigate to="/login" replace/>
  if (roles && !roles.includes(role ?? '') && !(isSuper && roles.includes('SUPER')))
    return <Shell><States loading={false} error="لا تملك صلاحية هذه الصفحة" reload={() => location.href='/'}><></></States></Shell>
  return <Shell><Suspense fallback={<PageSkeleton/>}>{children}</Suspense></Shell>
}
const STAFF = ['ORGANIZATION_OWNER','ADMIN','TEACHER','ASSISTANT']
export default function App() {
  return <LangProvider><AuthProvider><LazyMotion features={domAnimation} strict><BrowserRouter><Routes>
    <Route path="/login" element={<P.Login/>}/>
    <Route path="/o/:slug/login" element={<P.Login/>}/>
    <Route path="/o/:slug" element={<P.PublicOrg/>}/>
    <Route path="/apply" element={<P.TrialApply/>}/>
    <Route path="/invite/:token" element={<P.Invite/>}/>
    <Route path="/reset" element={<P.Reset/>}/>
    <Route path="/reset-password" element={<P.Reset/>}/>
    <Route path="/" element={<Guard><Home/></Guard>}/>
    <Route path="/students" element={<Guard roles={STAFF}><S.Students/></Guard>}/>
    <Route path="/groups" element={<Guard roles={STAFF}><S.Groups/></Guard>}/>
    <Route path="/attendance" element={<Guard roles={STAFF}><Attendance/></Guard>}/>
    <Route path="/calendar" element={<Guard><Calendar/></Guard>}/>
    <Route path="/exams" element={<Guard roles={STAFF}><S.Exams/></Guard>}/>
    <Route path="/homework" element={<Guard roles={STAFF}><S.Homework/></Guard>}/>
    <Route path="/lessons" element={<Guard roles={STAFF}><S.Lessons/></Guard>}/>
    <Route path="/watch/:materialId" element={<Guard><P.Watch/></Guard>}/>
    <Route path="/finance" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN','ASSISTANT']}><S.Finance/></Guard>}/>
    <Route path="/reports" element={<Guard roles={STAFF}><S.Reports/></Guard>}/>
    <Route path="/revision" element={<Guard roles={STAFF}><S.Revision/></Guard>}/>
    <Route path="/smart" element={<Guard roles={STAFF}><S.Smart/></Guard>}/>
    <Route path="/platform" element={<Guard roles={['SUPER']}><A.Platform/></Guard>}/>
    <Route path="/subscription" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><A.Subscription/></Guard>}/>
    <Route path="/organizations" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><A.Organizations/></Guard>}/>
    <Route path="/notifications" element={<Guard><S.Notifications/></Guard>}/>
    <Route path="/attendance/scan" element={<Guard roles={STAFF}><D.QrScan/></Guard>}/>
    <Route path="/exams/editor" element={<Guard roles={STAFF}><D.McqEditor/></Guard>}/>
    <Route path="/groups/print" element={<Guard roles={STAFF}><D.PrintSheets/></Guard>}/>
    <Route path="/students/import" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><D.BulkImport/></Guard>}/>
    <Route path="/whatsapp" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><D.WhatsAppSettings/></Guard>}/>
    <Route path="/leaderboard" element={<Guard><D.Leaderboard/></Guard>}/>
    <Route path="/branches" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><D.Branches/></Guard>}/>
    <Route path="/exports" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><D.ExportsSecurity/></Guard>}/>
    <Route path="/exams/:examId/take" element={<Guard><R.ExamTake/></Guard>}/>
    <Route path="/identity" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><R.IdentityEditor/></Guard>}/>
    <Route path="/payment-methods" element={<Guard roles={['ORGANIZATION_OWNER']}><R.PaymentMethods/></Guard>}/>
    <Route path="/profile" element={<Guard><A.Profile/></Guard>}/>
    <Route path="*" element={<P.NotFound/>}/>
  </Routes></BrowserRouter></LazyMotion></AuthProvider></LangProvider>
}
