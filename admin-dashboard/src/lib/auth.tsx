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
import {
  ApiError,
  api,
  login as apiLogin,
  loginTotp as apiLoginTotp,
  logout as apiLogout,
} from './api'
import type { Me, Membership, Role } from './types'
import { apiErrorLabel, useLang } from './i18n'

export interface OrgContext {
  organizationId: string
  role: Role
  membership: Membership
}

interface AuthState {
  user: Me | null
  loading: boolean
  /** Transient /auth/me failure (network/5xx/429): the session may
   *  still be valid, so this is NOT a logout — ProtectedRoute shows
   *  a retry screen instead of redirecting to /login. Null when the
   *  last check succeeded or proved there is no session (401). */
  authError: string | null
  retryAuth: () => Promise<Me | null>
  /** The organization currently selected in the dashboard. */
  org: OrgContext | null
  setOrg: (organizationId: string) => void
  /** Step 5: resolves with the signed-in user so the login page can
   *  restore only THIS user's last route (never another account's). */
  /** Resolves with the signed-in user, or with a TOTP challenge
   *  when the account has 2FA on (no session exists yet then —
   *  completeTotpLogin finishes the sign-in). */
  login: (
    email: string,
    password: string,
  ) => Promise<{ me: Me | null; totpChallenge: string | null }>
  completeTotpLogin: (
    challengeToken: string,
    code: string,
  ) => Promise<Me | null>
  logout: () => Promise<void>
  /** Role of the current user inside the selected organization. */
  role: Role | null
  /** Phase 18: the ONE job of an assistant account in the selected
   *  org ('attendance' / 'grades' / 'fees' / 'all'); null for other
   *  roles and for legacy assistant accounts with no job set. */
  assistantJob: string | null
  /** True when the user can see org management (owner/admin of selected org). */
  canManageOrg: boolean
  /** Finance page access: owner/admin/assistant supervision.
   *  Dec 12 payment privacy — supervision sees WHO paid (status),
   *  never amounts; the backend nulls every amount for them. */
  canSeeFinance: boolean
  /** True only for the org owner (full amounts/totals/income). */
  isOwner: boolean
  /** True when amounts may render (owner, or student/parent own). */
  canSeeAmounts: boolean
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
  const [authError, setAuthError] = useState<string | null>(null)
  const [org, setOrgState] = useState<OrgContext | null>(null)
  // Phase 17 Step 8 (D-03): loadMe is async (it probes /auth/me over
  // the network), so it can resolve after unmount — never setState then.
  const mountedRef = useRef(true)
  const userRef = useRef<Me | null>(null)

  const loadMe = useCallback(async (): Promise<Me | null> => {
    // Phase 17 Step 8 (D-03): no local token to check — the session
    // lives in httpOnly cookies, so just ask the backend who we are.
    // A 401 means no session (the login page shows); the api client
    // already tried one silent refresh before giving up. A network
    // drop / 5xx / 429 proves nothing about the session: retry a
    // couple of times, then surface authError (retry screen) —
    // never silently kick a signed-in user to /login.
    const delays = [400, 900]
    for (let attempt = 0; ; attempt += 1) {
      try {
        const me = await api<Me>('/auth/me')
        if (!mountedRef.current) return me
        userRef.current = me
        setUser(me)
        setAuthError(null)
        setLoading(false)
        setOrgState((prev) => {
          if (prev) {
            const still = me.memberships.find((m) => m.organization_id === prev.organizationId)
            if (still) return { organizationId: still.organization_id, role: still.role, membership: still }
          }
          return pickDefaultOrg(me)
        })
        return me
      } catch (err) {
        const transient =
          !(err instanceof ApiError) ||
          err.status === 0 ||
          err.status === 429 ||
          err.status >= 500
        if (transient && attempt < delays.length) {
          await new Promise((r) => setTimeout(r, delays[attempt]))
          if (!mountedRef.current) return userRef.current
          continue
        }
        if (!mountedRef.current) return null
        setLoading(false)
        if (transient) {
          // Keep any already-loaded identity; only the check failed.
          setAuthError(
            err instanceof Error ? err.message : 'network',
          )
          return userRef.current
        }
        userRef.current = null
        setUser(null)
        setOrgState(null)
        setAuthError(null)
        return null
      }
    }
  }, [])

  const retryAuth = useCallback(async (): Promise<Me | null> => {
    setLoading(true)
    try {
      return await loadMe()
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [loadMe])

  useEffect(() => {
    mountedRef.current = true
    void loadMe()
    return () => {
      mountedRef.current = false
    }
  }, [loadMe])

  const login = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ me: Me | null; totpChallenge: string | null }> => {
      const result = await apiLogin(email, password)
      if (result.status === 'totp_required' && result.challenge_token) {
        return { me: null, totpChallenge: result.challenge_token }
      }
      setLoading(true)
      return { me: await loadMe(), totpChallenge: null }
    },
    [loadMe],
  )

  const completeTotpLogin = useCallback(
    async (challengeToken: string, code: string): Promise<Me | null> => {
      await apiLoginTotp(challengeToken, code)
      setLoading(true)
      return loadMe()
    },
    [loadMe],
  )

  const logout = useCallback(async () => {
    await apiLogout()
    userRef.current = null
    setAuthError(null)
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
      authError,
      retryAuth,
      org,
      setOrg,
      login,
      completeTotpLogin,
      logout,
      role,
      assistantJob: org?.membership.assistant_job ?? null,
      canManageOrg: role === 'ORGANIZATION_OWNER' || role === 'ADMIN',
      canSeeFinance:
        role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'ASSISTANT',
      isOwner: role === 'ORGANIZATION_OWNER',
      canSeeAmounts:
        role === 'ORGANIZATION_OWNER' || role === 'STUDENT' || role === 'PARENT',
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
  }, [user, loading, authError, retryAuth, org, setOrg, login, completeTotpLogin, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** Redirects to /login when there is no authenticated user. */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading, authError, retryAuth } = useAuth()
  const { t } = useLang()
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-accent/20 border-t-accent" />
      </div>
    )
  }
  if (!user && authError) {
    // Transient /auth/me failure: the session may still be valid —
    // say so and offer retry instead of a silent bounce to /login.
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm leading-6 text-danger-soft-text"
        >
          <p dir="auto" className="text-start font-semibold">
            {apiErrorLabel(t, authError)}
          </p>
          <button
            type="button"
            onClick={() => void retryAuth()}
            className="mt-3 inline-flex min-h-12 items-center justify-center rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-text transition hover:bg-surface-muted active:scale-[0.98]"
          >
            {t.retry}
          </button>
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

/**
 * Step 5 (landing route): may this user open `path` at all?
 *
 * Root cause of the parent-lands-on-/subscription bug: the login page
 * restored the last route of the most recent user ON THE DEVICE, so a
 * parent signing in after the owner was sent to the owner's
 * /subscription and hit a permission error. The login page now
 * restores only the signed-in user's own last route, and only when
 * this check passes; otherwise it lands on '/', where HomeRoute
 * renders the role's home (parent → أولادي, student → صفحتي,
 * platform-only super admin → platform, teacher → workspace,
 * owner — including a super admin who owns an org → dashboard).
 * The same check backs the route guards in App.tsx, so a typed or
 * stale URL can never land on a permission error either.
 */
export function canAccessPath(me: Me | null, path: string): boolean {
  if (!me) return false
  if (path === '/' || path === '/profile') return true
  const role = pickDefaultOrg(me)?.role ?? null
  if (path === '/platform') return me.is_super_admin
  // Super admin with no org membership: platform only — every org
  // page is a dead end ("no organization linked") for them.
  if (!role) return false
  if (role === 'STUDENT' || role === 'PARENT') {
    return (
      path === '/reports' ||
      path === '/notifications' ||
      path === '/calendar' ||
      path === '/homework' ||
      path.startsWith('/watch/')
    )
  }
  // Staff (owner/admin/teacher/assistant).
  if (path === '/subscription' || path === '/organizations') {
    return role === 'ORGANIZATION_OWNER' || role === 'ADMIN'
  }
  // Finance: supervision (ASSISTANT) sees paid/unpaid status only —
  // same rule as App Guard (canSeeFinance) and the sidebar, so a
  // restored /finance route is not dropped for assistants.
  if (path === '/finance') {
    return (
      role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'ASSISTANT'
    )
  }
  return true
}

/** The route to open right after login: the user's own restored
 *  route when they may open it, else their role home ('/').
 *  Dec 15: a super admin WITH an org membership never restores
 *  /platform over their owner home — the stored last route was
 *  /platform (the old HomeRoute landing), which would keep hiding
 *  the v7 owner home after the HomeRoute fix. /platform stays one
 *  tap away in the drawer; a platform-only super admin still
 *  restores it. Same live lesson for /organizations: the cocktail
 *  home existed, but login restored the stored organizations page
 *  and hid it — an owner always lands home; organizations stays
 *  one tap away in the drawer. Other restored routes still win. */
export function landingPathFor(me: Me | null, restored: string | null): string {
  if (
    me &&
    restored === '/platform' &&
    me.is_super_admin &&
    me.memberships.length > 0
  )
    return '/'
  if (
    me &&
    restored === '/organizations' &&
    me.memberships.some((m) => m.role === 'ORGANIZATION_OWNER')
  )
    return '/'
  if (me && restored && canAccessPath(me, restored)) return restored
  return '/'
}
