import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Navigate } from 'react-router-dom'
import { api, login as apiLogin, logout as apiLogout } from './api'
import type { Me, Membership, Role } from './types'

export interface OrgContext {
  organizationId: string
  role: Role
  membership: Membership
}

interface AuthState {
  user: Me | null
  loading: boolean
  /** The organization currently selected in the dashboard. */
  org: OrgContext | null
  setOrg: (organizationId: string) => void
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Role of the current user inside the selected organization. */
  role: Role | null
  /** Phase 18: the ONE job of an assistant account in the selected
   *  org ('attendance' / 'grades' / 'fees' / 'all'); null for other
   *  roles and for legacy assistant accounts with no job set. */
  assistantJob: string | null
  /** True when the user can see org management (owner/admin of selected org). */
  canManageOrg: boolean
  /** True when the user can see finance (owner/admin only, RBAC rule 4). */
  canSeeFinance: boolean
  /** True when the user can manage students/groups (owner/admin/teacher). */
  canManageStudents: boolean
  /** True when the signed-in role is TEACHER or ASSISTANT (the teacher workspace). */
  isTeacher: boolean
  /** True when the user can record an attendance session (owner/admin/teacher/assistant). */
  canRecordAttendance: boolean
  /** True when the signed-in role is STUDENT (the student home). */
  isStudent: boolean
  /** True when the signed-in role is PARENT (the parent home). */
  isParent: boolean
  /** True when the signed-in user is a platform SUPER_ADMIN. */
  isSuperAdmin: boolean
}

const AuthContext = createContext<AuthState | null>(null)

const ORG_KEY = 'be-brand-org-id'

function pickDefaultOrg(me: Me): OrgContext | null {
  const saved = localStorage.getItem(ORG_KEY)
  const match = saved
    ? me.memberships.find((m) => m.organization_id === saved)
    : undefined
  const membership = match ?? me.memberships[0]
  if (!membership) return null
  return {
    organizationId: membership.organization_id,
    role: membership.role,
    membership,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [org, setOrgState] = useState<OrgContext | null>(null)
  // Phase 17 Step 8 (D-03): loadMe is async (it probes /auth/me over
  // the network), so it can resolve after unmount — never setState then.
  const mountedRef = useRef(true)

  const loadMe = useCallback(async () => {
    // Phase 17 Step 8 (D-03): no local token to check — the session
    // lives in httpOnly cookies, so just ask the backend who we are.
    // A 401 means no session (the login page shows); the api client
    // already tried one silent refresh before giving up.
    try {
      const me = await api<Me>('/auth/me')
      if (!mountedRef.current) return
      setUser(me)
      setOrgState((prev) => {
        if (prev) {
          const still = me.memberships.find((m) => m.organization_id === prev.organizationId)
          if (still) return { organizationId: still.organization_id, role: still.role, membership: still }
        }
        return pickDefaultOrg(me)
      })
    } catch {
      if (!mountedRef.current) return
      setUser(null)
      setOrgState(null)
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadMe()
    return () => {
      mountedRef.current = false
    }
  }, [loadMe])

  const login = useCallback(async (email: string, password: string) => {
    await apiLogin(email, password)
    setLoading(true)
    await loadMe()
  }, [loadMe])

  const logout = useCallback(async () => {
    await apiLogout()
    setUser(null)
    setOrgState(null)
    localStorage.removeItem(ORG_KEY)
  }, [])

  const setOrg = useCallback(
    (organizationId: string) => {
      if (!user) return
      const membership = user.memberships.find((m) => m.organization_id === organizationId)
      if (!membership) return
      localStorage.setItem(ORG_KEY, organizationId)
      setOrgState({ organizationId, role: membership.role, membership })
    },
    [user],
  )

  const value = useMemo<AuthState>(() => {
    const role = org?.role ?? null
    return {
      user,
      loading,
      org,
      setOrg,
      login,
      logout,
      role,
      assistantJob: org?.membership.assistant_job ?? null,
      canManageOrg: role === 'ORGANIZATION_OWNER' || role === 'ADMIN',
      canSeeFinance: role === 'ORGANIZATION_OWNER' || role === 'ADMIN',
      canManageStudents:
        role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'TEACHER',
      isTeacher: role === 'TEACHER' || role === 'ASSISTANT',
      canRecordAttendance:
        role === 'ORGANIZATION_OWNER' ||
        role === 'ADMIN' ||
        role === 'TEACHER' ||
        role === 'ASSISTANT',
      isStudent: role === 'STUDENT',
      isParent: role === 'PARENT',
      isSuperAdmin: user?.is_super_admin === true,
    }
  }, [user, loading, org, setOrg, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** Redirects to /login when there is no authenticated user. */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}
