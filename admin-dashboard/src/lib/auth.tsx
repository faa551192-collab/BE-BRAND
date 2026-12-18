import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, loginApi, ApiError } from './api'
import type { Me, Role } from './types'
import { clearApiCache } from './hooks'
interface Auth {
  user: Me|null; loading: boolean; authError: string|null; orgId: string|null; role: Role|null
  setOrg: (id: string) => void; login: (id: string, pw: string) => Promise<string|null>
  logout: () => Promise<void>; retry: () => void
  isOwner: boolean; canManage: boolean; canFinance: boolean; canRecordCollection: boolean; isStudent: boolean; isParent: boolean; isTeacher: boolean; isSuper: boolean
}
const Ctx = createContext<Auth|null>(null)
export const useAuth = () => { const v = useContext(Ctx); if (!v) throw new Error('auth'); return v }
// /auth/me exactly once per boot: StrictMode double-effects, remounts
// and concurrent Guard mounts all share this promise. Only an explicit
// retry, a fresh login, or logout invalidates it.
let bootMe: Promise<Me> | null = null
function meOnce(force = false): Promise<Me> {
  if (force) bootMe = null
  bootMe ??= api<Me>('/auth/me')
  return bootMe
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me|null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string|null>(null)
  const [orgId, setOrgId] = useState<string|null>(() => localStorage.getItem('bb-org'))
  const load = useCallback(async (force = false) => {
    setLoading(true)
    try {
      const me = await meOnce(force)
      setUser(me); setAuthError(null)
      setOrgId(prev => me.memberships.some(m => m.organization_id === prev) ? prev : me.memberships[0]?.organization_id ?? null)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setUser(null); setAuthError(null) }
      else setAuthError(e instanceof Error ? e.message : 'network')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (orgId) localStorage.setItem('bb-org', orgId) }, [orgId])
  const role = user?.memberships.find(m => m.organization_id === orgId)?.role ?? null
  const value = useMemo<Auth>(() => ({
    user, loading, authError, orgId, role,
    setOrg: setOrgId,
    login: async (id, pw) => {
      clearApiCache(); bootMe = null
      const r = await loginApi(id, pw)
      if (r.status === 'totp_required') return r.challenge_token ?? 'totp'
      await load(true); return null
    },
    logout: async () => {
      clearApiCache(); bootMe = null
      await api('/auth/logout', { method:'POST' }).catch(()=>{})
      setUser(null); setOrgId(null); localStorage.removeItem('bb-org')
    },
    retry: () => void load(true),
    isOwner: role === 'ORGANIZATION_OWNER',
    canManage: role === 'ORGANIZATION_OWNER' || role === 'ADMIN',
    // Amounts are owner-only (finance_privacy.py). Collection
    // recording is separate and never exposes amounts in UI.
    canFinance: role === 'ORGANIZATION_OWNER',
    canRecordCollection: role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'ASSISTANT',
    isStudent: role === 'STUDENT', isParent: role === 'PARENT',
    isTeacher: role === 'TEACHER' || role === 'ASSISTANT',
    isSuper: user?.is_super_admin === true,
  }), [user, loading, authError, orgId, role, load])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
