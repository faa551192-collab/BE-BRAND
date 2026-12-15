/**
 * Phase 1 (structure/navigation): the ONE nav definition for the
 * whole shell — drawer, desktop sidebar, mobile bottom dock and
 * the Ctrl+K command palette all read it, so destinations, order,
 * labels and role visibility can never drift between surfaces
 * again (they had: parent order differed drawer vs dock, the
 * super-admin-with-no-org dock had a single stretched item, the
 * assistant's finance page never reached the dock, a super admin
 * with an org saw two destinations for the same Platform page,
 * and the palette was missing homework/lessons/smart tools while
 * hiding attendance from assistants).
 */
import {
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  CreditCard,
  Crown,
  FileText,
  GraduationCap,
  LayoutDashboard,
  NotebookPen,
  Sparkles,
  User,
  Users,
  Video,
  Wallet,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from './auth'
import type { Strings, TranslationKey } from './i18n'

export type NavGroupId = 'daily' | 'studentsMoney' | 'content' | 'settings'

export interface NavItem {
  id: string
  to: string
  group: NavGroupId
  labelKey: TranslationKey
  /** Short label for the 360px dock; defaults to labelKey. */
  dockLabelKey?: TranslationKey
  icon: LucideIcon
  end?: boolean
  /** Student-home section (/?section=…), owner decision Dec 13:
   *  the student's sections live in drawer/dock, no in-page tabs. */
  studentSection?: string
  /** Dock position when the item belongs in the bottom nav. */
  dockOrder?: number
}

export const NAV: NavItem[] = [
  { id: 'dashboard', to: '/', group: 'daily', labelKey: 'dashboard', dockLabelKey: 'dashboardShort', icon: LayoutDashboard, end: true, dockOrder: 1 },
  { id: 'student-overview', to: '/', group: 'daily', labelKey: 'studentTabOverview', icon: LayoutDashboard, studentSection: 'overview', dockOrder: 1 },
  { id: 'student-learn', to: '/?section=learn', group: 'daily', labelKey: 'studentTabLearn', icon: Video, studentSection: 'learn', dockOrder: 2 },
  { id: 'student-exams', to: '/?section=exams', group: 'daily', labelKey: 'studentTabExams', icon: GraduationCap, studentSection: 'exams', dockOrder: 3 },
  { id: 'student-account', to: '/?section=account', group: 'daily', labelKey: 'studentTabAccount', icon: Wallet, studentSection: 'account', dockOrder: 4 },
  { id: 'attendance', to: '/attendance', group: 'daily', labelKey: 'attendance', dockLabelKey: 'attendanceShort', icon: CalendarCheck, dockOrder: 4 },
  { id: 'calendar', to: '/calendar', group: 'daily', labelKey: 'calendar', dockLabelKey: 'calendarShort', icon: CalendarDays, dockOrder: 3 },
  { id: 'students', to: '/students', group: 'studentsMoney', labelKey: 'students', dockLabelKey: 'studentsShort', icon: Users, dockOrder: 2 },
  { id: 'groups', to: '/groups', group: 'studentsMoney', labelKey: 'groups', dockLabelKey: 'groupsShort', icon: BookOpen, dockOrder: 3 },
  { id: 'finance', to: '/finance', group: 'studentsMoney', labelKey: 'finance', dockLabelKey: 'financeShort', icon: Wallet, dockOrder: 6 },
  { id: 'reports', to: '/reports', group: 'studentsMoney', labelKey: 'reports', dockLabelKey: 'reportsShort', icon: FileText, dockOrder: 2 },
  { id: 'exams', to: '/exams', group: 'content', labelKey: 'exams', dockLabelKey: 'examsShort', icon: GraduationCap, dockOrder: 5 },
  // Phase 21C: revision studio (staff only; students' revision
  // quizzes live on their home page).
  { id: 'revision', to: '/revision', group: 'content', labelKey: 'revisionStudio', icon: Sparkles },
  { id: 'homework', to: '/homework', group: 'content', labelKey: 'homework', icon: NotebookPen },
  { id: 'lessons', to: '/lessons', group: 'content', labelKey: 'lessons', icon: Video },
  { id: 'platform', to: '/platform', group: 'settings', labelKey: 'platform', dockLabelKey: 'platformShort', icon: Crown, dockOrder: 1 },
  { id: 'subscription', to: '/subscription', group: 'settings', labelKey: 'mySubscription', icon: CreditCard },
  { id: 'organizations', to: '/organizations', group: 'settings', labelKey: 'organizations', icon: Building2 },
  // Account page (حسابي) — every role: the only place to change
  // your own password.
  { id: 'profile', to: '/profile', group: 'settings', labelKey: 'profile', dockLabelKey: 'profileShort', icon: User, dockOrder: 5 },
  // Phase 23B smart tools (staff only). Wand icon: Sparkles is
  // already the revision studio's — two identical icons in one
  // drawer read as the same destination.
  { id: 'smart', to: '/smart', group: 'settings', labelKey: 'smartTools', icon: WandSparkles },
]

export const NAV_GROUPS: Array<{ id: NavGroupId; labelKey: TranslationKey }> = [
  { id: 'daily', labelKey: 'navGroupDaily' },
  { id: 'studentsMoney', labelKey: 'navGroupStudentsMoney' },
  { id: 'content', labelKey: 'navGroupContent' },
  { id: 'settings', labelKey: 'navGroupSettings' },
]

/** The role facts nav visibility depends on, read once per surface. */
export interface NavCtx {
  canManageOrg: boolean
  canSeeFinance: boolean
  isTeacher: boolean
  isAssistant: boolean
  isStudent: boolean
  isParent: boolean
  isSuperAdmin: boolean
  superNoOrg: boolean
}

export function useNavCtx(): NavCtx {
  const { org, role, canManageOrg, canSeeFinance, isTeacher, isStudent, isParent, isSuperAdmin } =
    useAuth()
  return {
    canManageOrg,
    canSeeFinance,
    isTeacher,
    isAssistant: role === 'ASSISTANT',
    isStudent,
    isParent,
    isSuperAdmin,
    superNoOrg: isSuperAdmin && !org,
  }
}

/** Drawer/sidebar visibility — same permission rules as the route
 *  guards in App.tsx, so the nav never offers a dead end. */
export function navVisible(item: NavItem, ctx: NavCtx): boolean {
  if (item.studentSection) return ctx.isStudent
  // Super admin with no org: platform + account only — every org
  // page is a dead end for them.
  if (ctx.superNoOrg) return item.id === 'platform' || item.id === 'profile'
  if (ctx.isStudent)
    return item.id === 'reports' || item.id === 'calendar' || item.id === 'profile'
  if (ctx.isParent)
    return (
      item.id === 'dashboard' ||
      item.id === 'reports' ||
      item.id === 'calendar' ||
      item.id === 'profile'
    )
  // Staff (owner/admin/teacher/assistant; a super admin with an org
  // membership lands here too).
  if (item.id === 'finance') return ctx.canSeeFinance
  // Dec 15: a super admin WITH an org lands on the owner home, so
  // «المنصة» is its own drawer destination again (it was hidden
  // when home WAS the platform page, which hid the v7 owner home).
  if (item.id === 'platform') return ctx.isSuperAdmin
  if (item.id === 'subscription' || item.id === 'organizations')
    return ctx.canManageOrg
  return true
}

/** Dock membership: at most five destinations per role, the ones
 *  opened daily. Everything else stays one tap away in the drawer. */
export function dockVisible(item: NavItem, ctx: NavCtx): boolean {
  if (item.dockOrder === undefined || !navVisible(item, ctx)) return false
  if (ctx.superNoOrg) return item.id === 'platform' || item.id === 'profile'
  if (ctx.isStudent) return Boolean(item.studentSection) || item.id === 'profile'
  if (ctx.isParent)
    return ['dashboard', 'reports', 'calendar', 'profile'].includes(item.id)
  // Staff dock: home / students / groups / attendance / exams.
  // The assistant's daily work is attendance + who-paid status, so
  // finance takes the groups slot for them (groups stays in the
  // drawer); teachers/owners keep groups and reach finance there.
  if (ctx.isAssistant)
    return ['dashboard', 'students', 'attendance', 'exams', 'finance'].includes(item.id)
  return ['dashboard', 'students', 'groups', 'attendance', 'exams'].includes(item.id)
}

export function dockItems(ctx: NavCtx): NavItem[] {
  return NAV.filter((item) => dockVisible(item, ctx)).sort(
    (a, b) => (a.dockOrder ?? 99) - (b.dockOrder ?? 99),
  )
}

/** Drawer label: the home item is named for the role that lands on
 *  it (أولادي / مجموعاتي / المنصة / لوحة التحكم). */
export function navLabel(item: NavItem, ctx: NavCtx, t: Strings): string {
  if (item.id === 'dashboard') {
    if (ctx.isParent) return t.parentHome
    if (ctx.superNoOrg) return t.platform
    if (ctx.isTeacher) return t.teacherHome
  }
  return t[item.labelKey]
}

/** Dock label: short forms only — «My groups»/«Attendance»/«My
 *  account» truncated at 360px in English, «المجموعات» crowded it
 *  in Arabic. */
export function dockLabel(item: NavItem, ctx: NavCtx, t: Strings): string {
  if (item.id === 'dashboard') {
    if (ctx.isParent) return t.parentHomeShort
    if (ctx.superNoOrg) return t.platformShort
    return t.dashboardShort
  }
  return t[item.dockLabelKey ?? item.labelKey]
}

export function navIcon(item: NavItem, ctx: NavCtx): LucideIcon {
  // Platform-only super admin home = platform page, crown icon.
  // A super admin with an org gets the normal dashboard home.
  if (item.id === 'dashboard' && ctx.superNoOrg)
    return Crown
  return item.icon
}

/** Active test shared by drawer + dock so aria-current can never
 *  disagree between them. Returns null to let NavLink decide
 *  (plain prefix match for staff pages). */
export function navActiveOverride(
  item: NavItem,
  ctx: NavCtx,
  pathname: string,
  studentSection: string,
): boolean | null {
  if (item.studentSection) {
    if (pathname === '/') return studentSection === item.studentSection
    // Watching a lesson / doing homework is the learn section.
    if (pathname.startsWith('/watch/') || pathname === '/homework')
      return item.studentSection === 'learn'
    return false
  }
  // /watch/:id has no nav item of its own: it belongs to Lessons
  // for staff and to the parent home for parents (students are
  // handled by their learn section above).
  if (pathname.startsWith('/watch/')) {
    if (item.id === 'lessons') return !ctx.isParent
    if (item.id === 'dashboard') return ctx.isParent
    return false
  }
  if (pathname === '/homework' && ctx.isParent)
    return item.id === 'dashboard'
  // / and /platform render the same Platform page only for a
  // platform-only super admin; with an org they are two homes.
  if (item.id === 'dashboard' && ctx.superNoOrg)
    return pathname === '/' || pathname === '/platform'
  return null
}

