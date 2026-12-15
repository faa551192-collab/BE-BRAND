import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, loginApi, ApiError } from './api'
import type { Me, Role } from './types'
interface Auth {
  user: Me|null; loading: boolean; authError: string|null; orgId: string|null; role: Role|null
  setOrg: (id: string) => void; login: (id: string, pw: string) => Promise<string|null>
  logout: () => Promise<void>; retry: () => void
  isOwner: boolean; canManage: boolean; canFinance: boolean; isStudent: boolean; isParent: boolean; isTeacher: boolean; isSuper: boolean
}
const Ctx = createContext<Auth|null>(null)
export const useAuth = () => { const v = useContext(Ctx); if (!v) throw new Error('auth'); return v }
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me|null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string|null>(null)
  const [orgId, setOrgId] = useState<string|null>(() => localStorage.getItem('bb-org'))
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const me = await api<Me>('/auth/me')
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
      const r = await loginApi(id, pw)
      if (r.status === 'totp_required') return r.challenge_token ?? 'totp'
      await load(); return null
    },
    logout: async () => { await api('/auth/logout', { method:'POST' }).catch(()=>{}); setUser(null); setOrgId(null); localStorage.removeItem('bb-org') },
    retry: () => void load(),
    isOwner: role === 'ORGANIZATION_OWNER',
    canManage: role === 'ORGANIZATION_OWNER' || role === 'ADMIN',
    canFinance: role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'ASSISTANT',
    isStudent: role === 'STUDENT', isParent: role === 'PARENT',
    isTeacher: role === 'TEACHER' || role === 'ASSISTANT',
    isSuper: user?.is_super_admin === true,
  }), [user, loading, authError, orgId, role, load])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
