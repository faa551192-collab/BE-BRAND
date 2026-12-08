/**
 * Subscriptions & Commercial Readiness tests (Phase 14, Vitest + React
 * Testing Library, jsdom). The backend is mocked at the fetch level
 * with real API shapes — these tests prove the org subscription page
 * shows the plan, effective status, trial countdown and usage bars,
 * that past-due/suspended warnings and the dashboard banner appear,
 * and that the SUPER_ADMIN platform page shows stats, the orgs table
 * and the plans table and can change an org's subscription. The real
 * backend is exercised by the smoke check in
 * docs/PHASE14_SUBSCRIPTIONS_COMMERCIAL.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { Subscription } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

const ME_SUPER_ADMIN = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}

const TOKENS = {
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  token_type: 'bearer',
  expires_in: 900,
}

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'trial',
  settings: {},
}

const EMPTY_PAGE = { items: [], total: 0, page: 1, per_page: 20 }

const SUBSCRIPTION_TRIAL: Subscription = {
  id: 'sub-1',
  organization_id: ORG_ID,
  plan_id: 'plan-starter',
  plan_name: 'Starter',
  plan_slug: 'starter',
  status: 'trial',
  effective_status: 'trial',
  provider: 'manual',
  trial_ends_at: '2026-12-23T00:00:00Z',
  current_period_start: '2026-12-09T00:00:00Z',
  current_period_end: '2026-12-23T00:00:00Z',
  cancelled_at: null,
  trial_days_left: 2,
  usage: {
    students: { used: 3, limit: 50 },
    groups: { used: 1, limit: 5 },
    teachers: { used: 1, limit: 2 },
    video_lessons: { used: 0, limit: 10 },
  },
  created_at: '2026-12-09T00:00:00Z',
  updated_at: '2026-12-09T00:00:00Z',
}

const SUBSCRIPTION_PAST_DUE: Subscription = {
  ...SUBSCRIPTION_TRIAL,
  status: 'past_due',
  effective_status: 'past_due',
  trial_days_left: null,
  trial_ends_at: null,
}

const SUBSCRIPTION_SUSPENDED: Subscription = {
  ...SUBSCRIPTION_TRIAL,
  status: 'suspended',
  effective_status: 'suspended',
  trial_days_left: null,
  trial_ends_at: null,
}

const PLANS = [
  {
    id: 'plan-starter',
    name: 'Starter',
    slug: 'starter',
    description: 'Trial plan for new organizations.',
    price_monthly_piasters: 0,
    currency: 'EGP',
    trial_days: 14,
    max_students: 50,
    max_groups: 5,
    max_teachers: 2,
    max_video_lessons: 10,
    is_active: true,
    is_default: true,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  },
  {
    id: 'plan-growth',
    name: 'Growth',
    slug: 'growth',
    description: 'For growing centers.',
    price_monthly_piasters: 29900,
    currency: 'EGP',
    trial_days: 14,
    max_students: 300,
    max_groups: 20,
    max_teachers: 10,
    max_video_lessons: 100,
    is_active: true,
    is_default: false,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  },
]

const PLATFORM_STATS = {
  total_organizations: 2,
  organizations_by_status: { trial: 1, active: 1 },
  total_users: 12,
  total_students: 40,
  total_groups: 6,
  total_teachers: 4,
  total_payments_received_piasters: 250000,
  total_plans: 3,
}

const PLATFORM_ORGS = {
  items: [
    {
      organization_id: ORG_ID,
      name: 'مركز النور',
      slug: 'al-nour',
      subscription_status: 'trial',
      stored_status: 'trial',
      plan_name: 'Starter',
      plan_slug: 'starter',
      trial_ends_at: '2026-12-23T00:00:00Z',
      students_count: 3,
      created_at: '2026-12-09T00:00:00Z',
    },
    {
      organization_id: '22222222-2222-2222-2222-222222222222',
      name: 'مركز الفجر',
      slug: 'al-fajr',
      subscription_status: 'active',
      stored_status: 'active',
      plan_name: 'Growth',
      plan_slug: 'growth',
      trial_ends_at: null,
      students_count: 37,
      created_at: '2026-12-09T00:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(
  me: typeof ME_OWNER | typeof ME_SUPER_ADMIN,
  subscription: Subscription = SUBSCRIPTION_TRIAL,
) {
  const calls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) return jsonResponse(TOKENS)
    if (url.endsWith('/auth/me')) return jsonResponse(me)
    if (url.includes('/platform/stats')) return jsonResponse(PLATFORM_STATS)
    if (url.includes('/platform/organizations') && url.includes('/subscription')) {
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse({ ...subscription, status: 'active', effective_status: 'active', plan_name: 'Growth', plan_slug: 'growth' })
      }
      return jsonResponse(subscription)
    }
    if (url.includes('/platform/organizations')) return jsonResponse(PLATFORM_ORGS)
    if (url.includes('/platform/plans')) return jsonResponse(PLANS)
    if (url.includes(`/organizations/${ORG_ID}/subscription`)) return jsonResponse(subscription)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) return jsonResponse(EMPTY_PAGE)
    if (url.includes('/students')) return jsonResponse(EMPTY_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(screen.getByPlaceholderText('name@example.com'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('org subscription page', () => {
  it('shows the plan, status, trial countdown and usage for a trial org', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('Starter')).toBeInTheDocument()
    expect(screen.getByText('تجريبي')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    // Usage bars: students 3/50, groups 1/5, teachers 1/2, lessons 0/10.
    expect(screen.getByText('3 / 50')).toBeInTheDocument()
    expect(screen.getByText('1 / 5')).toBeInTheDocument()
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getByText('0 / 10')).toBeInTheDocument()
  })

  it('shows the past-due warning and the dashboard banner', async () => {
    installFetch(ME_OWNER, SUBSCRIPTION_PAST_DUE)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Dashboard banner.
    expect(
      await screen.findByText(/اشتراكك متأخر الدفع/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('متأخر الدفع')).toBeInTheDocument()
    expect(screen.getByText(/اشتراكك متأخر الدفع/)).toBeInTheDocument()
  })

  it('shows the suspended warning', async () => {
    installFetch(ME_OWNER, SUBSCRIPTION_SUSPENDED)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    expect(await screen.findByText(/اشتراكك موقوف/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('موقوف')).toBeInTheDocument()
  })

  it('shows the trial-ending banner when 3 or fewer trial days are left', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    expect(await screen.findByText(/باقتك التجريبية تنتهي خلال 2/)).toBeInTheDocument()
  })

  it('does not show the platform nav item to an org owner', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    expect(screen.queryByRole('link', { name: 'المنصة' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'اشتراكي' })).toBeInTheDocument()
  })
})

describe('platform page', () => {
  it('is the super admin landing page and shows stats, orgs and plans', async () => {
    installFetch(ME_SUPER_ADMIN)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'admin@platform.example')
    expect(await screen.findByText('إحصائيات المنصة')).toBeInTheDocument()
    // Stats: 2 orgs, 40 students.
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('40')).toBeInTheDocument()
    // Orgs table.
    expect(screen.getByText('مركز النور')).toBeInTheDocument()
    expect(screen.getByText('مركز الفجر')).toBeInTheDocument()
    // Plans table — 'Growth' also appears as the plan of مركز الفجر
    // in the orgs table, so it occurs twice.
    expect(screen.getAllByText('Growth')).toHaveLength(2)
    expect(screen.getByText('299 ج.م')).toBeInTheDocument()
  })

  it('changes an org subscription through the platform endpoints', async () => {
    const { calls } = installFetch(ME_SUPER_ADMIN)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'admin@platform.example')
    await screen.findByText('إحصائيات المنصة')
    const editButtons = screen.getAllByRole('button', { name: 'تعديل' })
    await user.click(editButtons[0])
    expect(await screen.findByText(/اشتراك — مركز النور/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes(`/platform/organizations/${ORG_ID}/subscription`),
        ),
      ).toBe(true)
    })
  })

  it('shows the platform nav item to a super admin', async () => {
    installFetch(ME_SUPER_ADMIN)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'admin@platform.example')
    await screen.findByText('إحصائيات المنصة')
    expect(screen.getByRole('link', { name: 'المنصة' })).toBeInTheDocument()
  })
})
