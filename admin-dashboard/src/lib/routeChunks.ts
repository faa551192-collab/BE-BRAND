/**
 * Lazy route chunks (F1 perceived speed): one importer map shared by
 * App.tsx (React.lazy) and Layout.tsx (prefetch on nav hover /
 * touchstart / focus), so a tap usually finds the chunk already
 * downloaded and the content skeleton rarely shows. Prefetch is
 * fire-and-forget: a failed prefetch is ignored — the real
 * navigation will surface any error through the error boundary.
 */
export const routeImporters = {
  dashboard: () => import('../pages/Dashboard'),
  teacherHome: () => import('../pages/TeacherHome'),
  studentHome: () => import('../pages/StudentHome'),
  parentHome: () => import('../pages/ParentHome'),
  watchLesson: () => import('../pages/WatchLesson'),
  organizations: () => import('../pages/Organizations'),
  students: () => import('../pages/Students'),
  groups: () => import('../pages/Groups'),
  attendance: () => import('../pages/Attendance'),
  exams: () => import('../pages/Exams'),
  revision: () => import('../pages/Revision'),
  homework: () => import('../pages/Homework'),
  lessons: () => import('../pages/Lessons'),
  finance: () => import('../pages/Finance'),
  notifications: () => import('../pages/Notifications'),
  reports: () => import('../pages/Reports'),
  platform: () => import('../pages/Platform'),
  subscription: () => import('../pages/Subscription'),
  orgLanding: () => import('../pages/OrgLanding'),
  calendar: () => import('../pages/Calendar'),
  smart: () => import('../pages/SmartTools'),
  profile: () => import('../pages/Profile'),
  inviteRegister: () => import('../pages/InviteRegister'),
  resetPassword: () => import('../pages/ResetPassword'),
  trialApply: () => import('../pages/TrialApply'),
} as const

export type RouteChunkKey = keyof typeof routeImporters

const prefetched = new Set<string>()

/** Prefetch the chunk for a nav path ('/students' → Students). */
export function prefetchRoute(path: string): void {
  const raw = path.replace(/^\//, '').split('/')[0]
  const key = (raw === 'watch' ? 'watchLesson' : raw === 'teacher' ? 'teacherHome' : raw) as RouteChunkKey
  if (!key || prefetched.has(key) || !(key in routeImporters)) return
  prefetched.add(key)
  void routeImporters[key]().catch(() => {
    // Allow a later real navigation to retry.
    prefetched.delete(key)
  })
}
