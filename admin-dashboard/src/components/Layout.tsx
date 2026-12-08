import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Building2,
  CalendarCheck,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { api } from '../lib/api'
import type { Organization } from '../lib/types'
import { useEffect } from 'react'

const NAV = [
  { to: '/', labelKey: 'dashboard' as const, icon: LayoutDashboard, end: true },
  { to: '/organizations', labelKey: 'organizations' as const, icon: Building2, requiresManageOrg: true },
  { to: '/students', labelKey: 'students' as const, icon: Users },
  { to: '/groups', labelKey: 'groups' as const, icon: BookOpen },
  { to: '/attendance', labelKey: 'attendance' as const, icon: CalendarCheck },
  { to: '/exams', labelKey: 'exams' as const, icon: GraduationCap },
  { to: '/finance', labelKey: 'finance' as const, icon: Wallet },
] as const

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLang()
  const { org, canSeeFinance, canManageOrg, isTeacher, isStudent, isParent } = useAuth()
  return (
    <div className="flex h-full flex-col">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-3 px-5 py-5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-extrabold text-white">
          B
        </span>
        <span>
          <span className="block text-lg font-extrabold leading-5 text-slate-900">
            {t.appName}
          </span>
          <span className="block text-xs text-slate-500">{t.appSubtitle}</span>
        </span>
      </Link>
      <nav className="flex-1 space-y-1 px-3">
        {NAV.map((item) => {
          if (item.labelKey === 'finance' && !canSeeFinance) return null
          // Phase 11: member management is owner/admin only — teachers and
          // assistants never see the Organizations page (its members list
          // is OWNER/ADMIN-only in the API).
          if ('requiresManageOrg' in item && item.requiresManageOrg && !canManageOrg) return null
          // Phase 12: students and parents see ONLY their home page — the
          // admin pages are hidden from them (the backend forbids them
          // there anyway; the nav just doesn't offer what they can't do).
          if ((isStudent || isParent) && item.labelKey !== 'dashboard') return null
          const Icon = item.icon
          // Phase 11–12: the home item is the workspace for teachers, the
          // student's own page for students, and the children page for
          // parents.
          const label =
            item.labelKey === 'dashboard'
              ? isStudent
                ? t.studentHome
                : isParent
                  ? t.parentHome
                  : isTeacher
                    ? t.teacherHome
                    : t[item.labelKey]
              : t[item.labelKey]
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={'end' in item && item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              {label}
            </NavLink>
          )
        })}
      </nav>
      <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-400">
        <p className="ltr text-left font-mono" dir="ltr">
          {org ? org.organizationId.slice(0, 8) : '—'}
        </p>
        <p className="mt-1">{org?.role ?? '—'}</p>
      </div>
    </div>
  )
}

export default function Layout({ children }: { children?: ReactNode }) {
  const { t, toggle, lang } = useLang()
  const { user, org, setOrg, logout } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [orgError, setOrgError] = useState(false)

  // Load the organizations the user belongs to (for the org switcher).
  // SUPER_ADMIN has no memberships: org switching is not available.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const loaded: Organization[] = []
      for (const m of user.memberships) {
        try {
          const orgData = await api<Organization>(`/organizations/${m.organization_id}`)
          loaded.push(orgData)
        } catch {
          setOrgError(true)
        }
      }
      if (!cancelled) setOrgs(loaded)
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-slate-200 bg-white lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute inset-y-0 start-0 w-64 bg-white shadow-xl">
            <button
              className="absolute end-3 top-3 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              onClick={() => setMenuOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:ps-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
          <button
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {orgs.length > 1 && org && (
            <select
              value={org.organizationId}
              onChange={(e) => setOrg(e.target.value)}
              className="max-w-56 truncate rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
              aria-label={t.organization}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          {orgs.length === 1 && (
            <span className="truncate text-sm font-semibold text-slate-800">{orgs[0].name}</span>
          )}
          {orgError && orgs.length === 0 && (
            <span className="text-sm text-slate-400">{t.organization}</span>
          )}

          <div className="ms-auto flex items-center gap-2">
            <button
              onClick={toggle}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {lang === 'ar' ? 'English' : 'العربية'}
            </button>
            <span className="hidden text-sm text-slate-600 sm:block">{user?.full_name}</span>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              {t.logout}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  )
}
