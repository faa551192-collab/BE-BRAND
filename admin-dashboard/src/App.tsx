import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ErrorBoundary, MotionBoundary } from './components/ErrorBoundary'
import { LangProvider, useLang } from './lib/i18n'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/queryClient'
import { AuthProvider, useAuth } from './lib/auth'
const Shell = lazy(() => import('./components/shell').then(m => ({ default: m.Shell })))
const Home = lazy(() => import('./pages/home').then(m => ({ default: m.Home })))
const P = {
 Login: lazy(() => import('./pages/public').then(m=>({default:m.Login}))),
 PublicOrg: lazy(() => import('./pages/public').then(m=>({default:m.PublicOrg}))),
 TrialApply: lazy(() => import('./pages/public').then(m=>({default:m.TrialApply}))),
 Invite: lazy(() => import('./pages/public').then(m=>({default:m.Invite}))),
 Reset: lazy(() => import('./pages/public').then(m=>({default:m.Reset}))),
 Watch: lazy(() => import('./pages/public').then(m=>({default:m.Watch}))),
 NotFound: lazy(() => import('./pages/public').then(m=>({default:m.NotFound}))),
}
// Motion ships 0 bytes in the initial bundle: LazyMotion itself is a
// lazy chunk (named-import re-export in lib/lazy-motion so Rollup
// tree-shakes it alone — the old namespace import kept the full
// ~171 kB motion/react entry and static-linked the features chunk
// into the boot chain, which blanked the app offline), and
// domAnimation loads via motion-features after paint. If either
// chunk fails (offline/stale deploy) the app still renders without
// animation: MotionBoundary + the features catch below.
// No motion-showcase/debug route exists in production routing —
// unknown paths fall through to NotFound below.
const LazyMotion = lazy(() => import('./lib/lazy-motion'))
const loadFeatures = () => import('./lib/motion-features').then(m => m.default)
  .catch(() => { document.documentElement.classList.add('bb-no-motion'); return {} as never })
function PageSkeleton() {
  return <div aria-label="loading" aria-busy="true" className="page-skeleton">
    <div className="skel h-[150px] mb-5 !rounded-[32px]"/><div className="skel h-[54px] mb-4 !rounded-full"/>
    <div className="grid gap-3">{[0,1,2,3].map(i=><div key={i} className="skel h-[72px] !rounded-3xl"/>)}</div></div>
}
function GuardError({ error, reload, permission }: { error: string; reload: () => void; permission?: boolean }) {
  const { t, tx } = useLang()
  return <div role="alert" className="alert-mono p-6 text-center">
    <p className="font-bold mb-2">{tx(error)}</p>
    {permission && <p className="text-muted font-semibold mb-4">{tx('دورك الحالي لا يسمح بفتح هذه الصفحة. إن كنت تحتاجها لعملك، اطلب من مالك المركز منحك الصلاحية.')}</p>}
    <button className="btn btn-primary min-h-12" onClick={reload}>{permission ? t('backHome') : tx('حاول مرة أخرى')}</button></div>
}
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
const ExamResults = lazy(() => import('./pages/exams').then(m => ({ default: m.ExamResults })))
const MyResults = lazy(() => import('./pages/exams').then(m => ({ default: m.MyResults })))
const Attendance = lazy(() => import('./pages/attendance').then(m => ({ default: m.Attendance })))
const Calendar = lazy(() => import('./pages/calendar').then(m => ({ default: m.Calendar })))
const AuditLogs = lazy(() => import('./pages/trust').then(m => ({ default: m.AuditLogs })))
const Collection = lazy(() => import('./pages/trust').then(m => ({ default: m.Collection })))
function Guard({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loading, authError, retry, role, isSuper } = useAuth()
  if (loading) return <main className="p-6 max-w-md mx-auto"><PageSkeleton/></main>
  if (authError && !user) return <main className="p-6 max-w-md mx-auto"><GuardError error={authError} reload={retry}/></main>
  if (!user) return <Navigate to="/login" replace/>
  if (roles && !roles.includes(role ?? '') && !(isSuper && roles.includes('SUPER')))
    return <Suspense fallback={<PageSkeleton/>}><Shell><GuardError permission error="لا تملك صلاحية هذه الصفحة" reload={() => location.href='/'}/></Shell></Suspense>
  return <Suspense fallback={<PageSkeleton/>}><Shell><ErrorBoundary label="route"><Suspense fallback={<PageSkeleton/>}>{children}</Suspense></ErrorBoundary></Shell></Suspense>
}
const STAFF = ['ORGANIZATION_OWNER','ADMIN','TEACHER','ASSISTANT']
export default function App() {
  const app = <ErrorBoundary label="app"><BrowserRouter><Suspense fallback={<main className="p-6 max-w-3xl mx-auto"><PageSkeleton/></main>}><Routes>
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
    <Route path="/finance" element={<Guard roles={['ORGANIZATION_OWNER']}><S.Finance/></Guard>}/>
    <Route path="/collection" element={<Guard roles={['ORGANIZATION_OWNER']}><Collection/></Guard>}/>
    <Route path="/audit-logs" element={<Guard roles={['ORGANIZATION_OWNER']}><AuditLogs/></Guard>}/>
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
    <Route path="/exams/:examId/results" element={<Guard roles={STAFF}><ExamResults/></Guard>}/>
    <Route path="/my-results" element={<Guard><MyResults/></Guard>}/>
    <Route path="/identity" element={<Guard roles={['ORGANIZATION_OWNER','ADMIN']}><R.IdentityEditor/></Guard>}/>
    <Route path="/payment-methods" element={<Guard roles={['ORGANIZATION_OWNER']}><R.PaymentMethods/></Guard>}/>
    <Route path="/profile" element={<Guard><A.Profile/></Guard>}/>
    <Route path="*" element={<P.NotFound/>}/>
  </Routes></Suspense></BrowserRouter></ErrorBoundary>
  return <QueryClientProvider client={queryClient}><LangProvider><AuthProvider>
    <MotionBoundary fallback={app}>
      <Suspense fallback={<main className="p-6 max-w-3xl mx-auto"><PageSkeleton/></main>}>
        <LazyMotion features={loadFeatures} strict>{app}</LazyMotion>
      </Suspense>
    </MotionBoundary>
  </AuthProvider></LangProvider></QueryClientProvider>
}
