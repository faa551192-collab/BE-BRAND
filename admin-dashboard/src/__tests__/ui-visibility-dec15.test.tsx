/**
 * Dec 15 — «فين ال ui»: Mostafa is SUPER_ADMIN *and* a real
 * ORGANIZATION_OWNER. HomeRoute checked isSuperAdmin first, so he
 * landed on the old Platform composition and never saw the approved
 * v7 owner home; the nav also hid the /platform item (home *was*
 * platform) and labelled home «المنصة». A real membership must win
 * the landing (same rule as roleIdentity + backend permissions),
 * while /platform stays one tap away in the drawer. A super admin
 * with NO membership still lands on Platform.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from '../App'
import { landingPathFor } from '../lib/auth'
import { NAV, navLabel, navVisible, type NavCtx } from '../lib/nav'
import { STRING_TABLES } from '../lib/i18n-tables'
import type { Me } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

function me(role: string | null, isSuperAdmin = false): Me {
  return {
    id: 'user-x',
    email: 'x@example.com',
    full_name: 'مستخدم',
    is_super_admin: isSuperAdmin,
    memberships: role
      ? [{ organization_id: ORG_ID, role: role as Me['memberships'][number]['role'] }]
      : [],
  }
}

const ctx = (over: Partial<NavCtx>): NavCtx => ({
  canManageOrg: true,
  canSeeFinance: true,
  isTeacher: false,
  isAssistant: false,
  isStudent: false,
  isParent: false,
  isSuperAdmin: false,
  superNoOrg: false,
  ...over,
})
const item = (id: string) => NAV.find((i) => i.id === id)!

describe('super-admin WITH org membership lands on owner home', () => {
  it('login does not restore /platform over the owner home', () => {
    expect(landingPathFor(me('ORGANIZATION_OWNER', true), '/platform')).toBe('/')
    // Live Dec 15: cocktail home existed but login restored the
    // stored /organizations route, hiding home again.
    expect(landingPathFor(me('ORGANIZATION_OWNER', true), '/organizations')).toBe('/')
    expect(landingPathFor(me('ORGANIZATION_OWNER'), '/organizations')).toBe('/')
    expect(landingPathFor(me('ORGANIZATION_OWNER', true), '/students')).toBe('/students')
    // Super admin with no org: platform restore still works.
    expect(landingPathFor(me(null, true), '/platform')).toBe('/platform')
  })

  it('nav: home is the dashboard, /platform stays reachable', () => {
    const ownerSuper = ctx({ isSuperAdmin: true, superNoOrg: false })
    expect(navVisible(item('platform'), ownerSuper)).toBe(true)
    expect(navLabel(item('dashboard'), ownerSuper, STRING_TABLES.ar)).toBe(
      STRING_TABLES.ar.dashboard,
    )
    const platformOnly = ctx({ isSuperAdmin: true, superNoOrg: true })
    expect(navLabel(item('dashboard'), platformOnly, STRING_TABLES.ar)).toBe(
      STRING_TABLES.ar.platform,
    )
    // Plain owner never sees the platform item.
    expect(navVisible(item('platform'), ctx({}))).toBe(false)
  })
})

describe('HomeRoute precedence (rendered App)', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/')
    localStorage.clear()
  })
  afterEach(() => vi.restoreAllMocks())

  it('super-admin owner sees the v7 owner hero, not Platform stats', async () => {
    const hub = {
      business: {
        expected_piasters: 130000,
        collected_piasters: 4825000,
        remaining_piasters: 0,
        paid_students: 10,
        unpaid_students: 2,
        per_group: [],
        top_unpaid: [],
      },
      today_sessions: [],
      unscheduled_groups: [],
      alerts: { late_payers: [], many_absences: [] },
      needs_follow_up: [],
      pending_homework: { count: 0, items: [] },
      week_summary: {
        week_start: '2026-12-12',
        week_end: '2026-12-18',
        sessions: 0,
        attendance_rate_pct: null,
        collected_piasters: 0,
      },
      assistants: [],
      onboarding: null,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        const body = url.endsWith('/auth/me')
          ? { ...me('ORGANIZATION_OWNER', true), full_name: 'مصطفى' }
          : url.includes('/teacher/hub')
            ? hub
            : url.includes(`/organizations/${ORG_ID}`)
              ? {
                  id: ORG_ID,
                  name: 'Be Brand',
                  slug: 'be-brand',
                  phone: null,
                  address: null,
                  subscription_status: 'active',
                  settings: {},
                  is_brand_org: true,
                }
              : { items: [], total: 0, page: 1, per_page: 20 }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )
    render(<App />)
    // v7 owner hero label (المُحصَّل) — the giant-number home.
    expect((await screen.findAllByText('المُحصَّل')).length).toBeGreaterThan(0)
    expect(screen.queryByText('إحصائيات المنصة')).not.toBeInTheDocument()
  })
})
