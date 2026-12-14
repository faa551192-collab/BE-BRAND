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
  plan_grade_level: null,
  status: 'trial',
  effective_status: 'trial',
  provider: 'manual',
  trial_ends_at: '2027-01-08T00:00:00Z',
  current_period_start: '2026-12-09T00:00:00Z',
  current_period_end: '2027-01-08T00:00:00Z',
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

// Phase 17 Step 1: an org on a grade plan — Prep 1, 130 EGP/month
// per student, unlimited limits, grade shown under the plan name.
const SUBSCRIPTION_PREP1: Subscription = {
  ...SUBSCRIPTION_TRIAL,
  id: 'sub-2',
  plan_id: 'plan-prep1',
  plan_name: 'Prep 1',
  plan_slug: 'prep1',
  plan_grade_level: 'prep1',
  status: 'active',
  effective_status: 'active',
  trial_days_left: null,
  trial_ends_at: null,
  usage: {
    students: { used: 3, limit: null },
    groups: { used: 1, limit: null },
    teachers: { used: 1, limit: null },
    video_lessons: { used: 0, limit: null },
  },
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

// Phase 17 Step 1b: the org's own per-grade prices — Prep 1 is a
// custom 100 EGP override, Prep 2/3 use the platform defaults.
const PRICING = {
  organization_id: ORG_ID,
  prices: {
    prep1: { override_piasters: 10000, effective_piasters: 10000, source: 'org_override' },
    prep2: { override_piasters: null, effective_piasters: 13000, source: 'platform_default' },
    prep3: { override_piasters: null, effective_piasters: 15000, source: 'platform_default' },
  },
}

const PLANS = [
  {
    id: 'plan-starter',
    name: 'Starter',
    slug: 'starter',
    description: 'Trial plan for new organizations.',
    grade_level: null,
    price_monthly_piasters: 0,
    currency: 'EGP',
    trial_days: 30,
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
    id: 'plan-prep1',
    name: 'Prep 1',
    slug: 'prep1',
    description: 'Prep 1 — 130 EGP/month per student.',
    grade_level: 'prep1',
    price_monthly_piasters: 13000,
    currency: 'EGP',
    trial_days: 30,
    max_students: null,
    max_groups: null,
    max_teachers: null,
    max_video_lessons: null,
    is_active: true,
    is_default: false,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  },
  {
    id: 'plan-prep3',
    name: 'Prep 3',
    slug: 'prep3',
    description: 'Prep 3 — 150 EGP/month per student.',
    grade_level: 'prep3',
    price_monthly_piasters: 15000,
    currency: 'EGP',
    trial_days: 30,
    max_students: null,
    max_groups: null,
    max_teachers: null,
    max_video_lessons: null,
    is_active: true,
    is_default: false,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  },
]

// Approved pricing (Dec 14): Silver/Gold/Platinum catalogue.
const CATALOGUE = ['silver', 'gold', 'platinum'].map((slug, i) => {
  const monthly = [39900, 69900, 129900][i]
  return {
    id: `plan-${slug}`,
    name: slug,
    slug,
    description: null,
    grade_level: null,
    price_monthly_piasters: monthly,
    currency: 'EGP',
    trial_days: 30,
    max_students: [250, 800, null][i],
    max_groups: null,
    max_teachers: null,
    max_video_lessons: null,
    max_storage_mb: [5120, 20480, 102400][i],
    max_assistants: [2, 5, null][i],
    identity_level: i === 0 ? 'basic' : 'full',
    reports_enabled: i > 0,
    custom_domain_enabled: i === 2,
    priority_support: i === 2,
    included_whatsapp_messages: [0, 500, 2000][i],
    extra_student_price_piasters: [100, 75, null][i],
    is_active: true,
    is_default: false,
    created_at: '2026-12-14T00:00:00Z',
    updated_at: '2026-12-14T00:00:00Z',
    cycles: {
      monthly: { amount_piasters: monthly, period_days: 30, multiplier: 1 },
      term: { amount_piasters: monthly * 4, period_days: 135, multiplier: 4 },
      school_year: {
        amount_piasters: monthly * 8,
        period_days: 365,
        multiplier: 8,
      },
    },
  }
})

const PLATFORM_STATS = {
  total_organizations: 2,
  organizations_by_status: { trial: 1, active: 1 },
  total_users: 12,
  total_students: 40,
  total_groups: 6,
  total_teachers: 4,
  total_payments_received_piasters: 250000,
  total_plans: 6,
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
      trial_ends_at: '2027-01-08T00:00:00Z',
      students_count: 3,
      created_at: '2026-12-09T00:00:00Z',
    },
    {
      organization_id: '22222222-2222-2222-2222-222222222222',
      name: 'مركز الفجر',
      slug: 'al-fajr',
      subscription_status: 'active',
      stored_status: 'active',
      plan_name: 'Prep 3',
      plan_slug: 'prep3',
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
  // Phase 17 Step 1b: the pricing mock keeps state so a PATCH is
  // reflected in the next GET, like the real backend.
  const pricingState = JSON.parse(JSON.stringify(PRICING)) as typeof PRICING
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes('/platform/stats')) return jsonResponse(PLATFORM_STATS)
    if (url.includes('/platform/organizations') && url.includes('/subscription')) {
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse({ ...subscription, status: 'active', effective_status: 'active', plan_name: 'Prep 1', plan_slug: 'prep1', plan_grade_level: 'prep1' })
      }
      return jsonResponse(subscription)
    }
    if (url.includes('/platform/organizations')) return jsonResponse(PLATFORM_ORGS)
    if (url.includes('/platform/plans')) return jsonResponse(PLANS)
    if (url.includes(`/organizations/${ORG_ID}/pricing`)) {
      if ((init?.method ?? 'GET') === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, number | null>
        for (const [key, value] of Object.entries(body)) {
          const grade = key.replace('price_', '').replace('_piasters', '')
          const entry = pricingState.prices[grade as keyof typeof pricingState.prices]
          if (!entry) continue
          entry.override_piasters = value
          entry.effective_piasters =
            value ?? (grade === 'prep3' ? 15000 : 13000)
          entry.source = value === null ? 'platform_default' : 'org_override'
        }
        return jsonResponse(pricingState)
      }
      return jsonResponse(pricingState)
    }
    if (url.includes(`/organizations/${ORG_ID}/subscription/plans`)) return jsonResponse(CATALOGUE)
    if (url.includes(`/organizations/${ORG_ID}/subscription/invoices`)) {
      if ((init?.method ?? 'GET') === 'POST') {
        return jsonResponse(
          { id: 'inv-1', invoice_number: 'SUB-202612-TEST', status: 'open', amount_piasters: 69900, billing_cycle: 'monthly' },
          201,
        )
      }
      return jsonResponse(EMPTY_PAGE)
    }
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
    if (url.includes('/teacher/hub')) {
      return jsonResponse({
        business: {
          expected_piasters: 0,
          collected_piasters: 0,
          remaining_piasters: 0,
          paid_students: 0,
          unpaid_students: 0,
          per_group: [],
          top_unpaid: [],
        },
        today_sessions: [],
        unscheduled_groups: [],
        alerts: { late_payers: [], many_absences: [] },
        needs_follow_up: [],
        pending_homework: { count: 0, items: [] },
        week_summary: {
          week_start: '2026-12-05',
          week_end: '2026-12-11',
          sessions: 0,
          attendance_rate_pct: null,
          collected_piasters: 0,
        },
        assistants: [],
      })
    }
    if (url.includes('/fees')) return jsonResponse(EMPTY_PAGE)
    if (url.includes('/students')) return jsonResponse(EMPTY_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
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
    expect(await screen.findByText('باقة البداية')).toBeInTheDocument()
    expect(screen.getByText('تجريبي')).toBeInTheDocument()
    // Stat count-up animation: wait for the exact final value.
    expect(await screen.findByText('2')).toBeInTheDocument()
    // Usage bars: students 3/50, groups 1/5, teachers 1/2, lessons 0/10.
    expect(screen.getByText('3 / 50')).toBeInTheDocument()
    expect(screen.getByText('1 / 5')).toBeInTheDocument()
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getByText('0 / 10')).toBeInTheDocument()
  })

  it('shows the grade and unlimited usage for an org on a grade plan', async () => {
    installFetch(ME_OWNER, SUBSCRIPTION_PREP1)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('Prep 1')).toBeInTheDocument()
    // 'أولى إعدادي' now appears twice: under the plan name AND in
    // the per-grade pricing rows (Phase 17 Step 1b).
    expect(screen.getAllByText('أولى إعدادي').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('نشط')).toBeInTheDocument()
    // Unlimited limits render as ∞.
    expect(screen.getByText('3 / ∞')).toBeInTheDocument()
  })

  it('shows per-grade prices with custom vs default badges (Phase 17 Step 1b)', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('أسعار المنظمة')).toBeInTheDocument()
    // Prep 1 is the org's own custom price (100 EGP); Prep 2/3 use
    // the platform defaults (130 / 150 EGP).
    expect(screen.getByText('100 ج.م')).toBeInTheDocument()
    expect(screen.getByText('130 ج.م')).toBeInTheDocument()
    expect(screen.getByText('150 ج.م')).toBeInTheDocument()
    expect(screen.getByText('مخصص')).toBeInTheDocument()
    expect(screen.getAllByText('افتراضي')).toHaveLength(2)
    // The custom override is pre-filled in its input; defaults are blank.
    expect(screen.getByLabelText('أولى إعدادي (ج.م)')).toHaveValue(100)
    expect(screen.getByLabelText('تانية إعدادي (ج.م)')).toHaveValue(null)
    expect(screen.getByLabelText('تالتة إعدادي (ج.م)')).toHaveValue(null)
  })

  it('shows per-grade prices in English with LTR direction (Phase 17 Step 1b)', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    await screen.findByText('أسعار المنظمة')
    await user.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr')
    })
    expect(document.documentElement.lang).toBe('en')
    expect(await screen.findByText('Organization prices')).toBeInTheDocument()
    expect(screen.getAllByText(/100/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/130/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/150/).length).toBeGreaterThan(0)
    expect(screen.getByText('Custom')).toBeInTheDocument()
    expect(screen.getAllByText('Default')).toHaveLength(2)
    expect(screen.getByLabelText('Prep 1 (EGP)')).toHaveValue(100)
  })

  it('saves a custom per-grade price in piasters (Phase 17 Step 1b)', async () => {
    const { calls } = installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    await screen.findByText('أسعار المنظمة')
    await user.clear(screen.getByLabelText('تانية إعدادي (ج.م)'))
    await user.type(screen.getByLabelText('تانية إعدادي (ج.م)'), '120')
    await user.click(screen.getByRole('button', { name: 'حفظ الأسعار' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes(`/organizations/${ORG_ID}/pricing`) &&
            c.includes('"price_prep2_piasters":12000'),
        ),
      ).toBe(true)
    })
    expect(await screen.findByText('تم حفظ الأسعار')).toBeInTheDocument()
    expect(screen.getByText('120 ج.م')).toBeInTheDocument()
  })

  it('shows the past-due warning and the dashboard banner', async () => {
    installFetch(ME_OWNER, SUBSCRIPTION_PAST_DUE)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Dashboard banner.
    expect(
      await screen.findByText(
        'اشتراكك متأخر في الدفع — إضافة طلاب أو مجموعات جديدة متوقفة حتى تجدّد الاشتراك. اضغط لعرض التفاصيل.',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('متأخر الدفع')).toBeInTheDocument()
    expect(
      screen.getByText(
        'اشتراكك متأخر في الدفع — لن تتمكن من إضافة طلاب أو مجموعات أو مدرّسين أو دروس جديدة حتى تجدّد الاشتراك. يمكنك الاستمرار في العمل وتسجيل المدفوعات.',
      ),
    ).toBeInTheDocument()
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
    expect(await screen.findByText(
        /باقتك التجريبية هتنتهي خلال \u20682\u2069 \u2068أيام\u2069 — تواصل مع إدارة المنصة لتفعيل اشتراكك\./,
      )).toBeInTheDocument()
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
    // Stats: 2 orgs, 40 students. Stat values count up
    // (AnimatedValue, 700ms), so wait for the exact final values.
    expect(await screen.findByText('2')).toBeInTheDocument()
    expect(await screen.findByText('40')).toBeInTheDocument()
    // Orgs table.
    expect(screen.getByText('مركز النور')).toBeInTheDocument()
    expect(screen.getByText('مركز الفجر')).toBeInTheDocument()
    // Plans table — 'Prep 3' also appears as the plan of مركز الفجر
    // in the orgs table, so it occurs twice.
    expect(screen.getAllByText('Prep 3')).toHaveLength(2)
    expect(screen.getByText('130 ج.م')).toBeInTheDocument()
    expect(screen.getByText('150 ج.م')).toBeInTheDocument()
    // Grade column: Prep 1 shows أولى إعدادي, Starter shows —.
    expect(screen.getByText('أولى إعدادي')).toBeInTheDocument()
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
    // Step 5: sidebar + bottom nav both carry the platform item.
    expect(screen.getAllByRole('link', { name: 'المنصة' }).length).toBeGreaterThan(0)
  })
})

describe('approved plan catalogue (Dec 14)', () => {
  it('shows Silver/Gold/Platinum, term pricing, and honest storage note', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await user.click(await screen.findByRole('link', { name: 'اشتراكي' }))
    expect(await screen.findByText('باقات الاشتراك')).toBeTruthy()
    expect(screen.getByText(/Silver/)).toBeTruthy()
    expect(screen.getByText(/Gold/)).toBeTruthy()
    expect(screen.getByText(/Platinum/)).toBeTruthy()
    expect(screen.getByText(/مش للبيع قبل نقل الملفات/)).toBeTruthy()
    expect(screen.getByText(/بعد دفع رسوم تفعيل إضافة/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /ترم/ }))
    // Gold term = 4 x 699 = 2,796 EGP (Arabic-Indic digits render).
    await waitFor(() =>
      expect(document.body.textContent).toMatch(/٢٬٧٩٦|2,796|2796/),
    )
  })
})
