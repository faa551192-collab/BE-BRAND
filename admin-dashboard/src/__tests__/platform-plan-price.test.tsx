/**
 * Platform new-plan price in EGP (Phase 20B bug fix, Vitest + React
 * Testing Library, jsdom). The backend stores money as integer
 * piasters, but the Platform page's new-plan form used to ask the
 * human for piasters ("السعر الشهري (بالبياستر)") and send the raw
 * number as piasters — so typing 250 meaning 250 EGP created a
 * 2.50 EGP plan. These tests prove the form now works in EGP: the
 * label says جنيه, typing 250 sends price_monthly_piasters 25000,
 * and a 25000-piaster plan displays as 250 جنيه. The plans table
 * display (formatEgp) was already correct and is covered here too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ME_SUPER_ADMIN = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}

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
      organization_id: '11111111-1111-1111-1111-111111111111',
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
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

// A plan priced at 25000 piasters = 250 EGP — the exact value from
// the bug report (the owner typed 250 meaning 250 EGP).
const PLANS = [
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
    id: 'plan-growth',
    name: 'Growth',
    slug: 'growth',
    description: 'Growth — 250 EGP/month.',
    grade_level: null,
    price_monthly_piasters: 25000,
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const calls: string[] = []
  const plansState = JSON.parse(JSON.stringify(PLANS)) as typeof PLANS
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`)
    if (url.endsWith('/auth/login')) {
      loggedIn = true
      return jsonResponse({ status: 'ok', expires_in: 900 })
    }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? jsonResponse(ME_SUPER_ADMIN)
        : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    }
    if (url.includes('/platform/stats')) return jsonResponse(PLATFORM_STATS)
    if (url.includes('/platform/organizations')) return jsonResponse(PLATFORM_ORGS)
    if (url.includes('/platform/plans')) {
      if ((init?.method ?? 'GET') === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        const created = { ...body, id: 'plan-new', is_active: true, is_default: false }
        plansState.push(created as (typeof PLANS)[number])
        return jsonResponse(created, 201)
      }
      return jsonResponse(plansState)
    }
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAsSuperAdmin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByPlaceholderText('name@example.com'), 'admin@platform.example')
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

describe('platform new-plan price in EGP', () => {
  it('labels the price in جنيه and sends 250 EGP as 25000 piasters', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    // The word "بياستر" must not appear anywhere on the page.
    expect(document.body.textContent).not.toContain('بياستر')

    await user.click(screen.getByRole('button', { name: 'إنشاء باقة' }))
    const priceInput = screen.getByLabelText('الرسوم الشهرية (جنيه)')
    expect(priceInput).toBeInTheDocument()
    await user.type(screen.getByLabelText('اسم الباقة'), 'Pro')
    await user.type(screen.getByLabelText('المعرّف المختصر'), 'pro')
    await user.clear(priceInput)
    await user.type(priceInput, '250')
    await user.click(screen.getByRole('button', { name: 'حفظ الباقة' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes('/platform/plans') &&
            c.includes('"price_monthly_piasters":25000'),
        ),
      ).toBe(true)
    })
    // The created plan comes back in the reloaded table (Growth is
    // already there at 250 ج.م too, so assert on the new plan's name).
    expect(await screen.findByText('Pro')).toBeInTheDocument()
    expect(screen.getAllByText('250 ج.م')).toHaveLength(2)
  })

  it('displays a 25000-piaster plan as 250 جنيه in the plans table', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    expect(screen.getByText('250 ج.م')).toBeInTheDocument()
    expect(screen.getByText('130 ج.م')).toBeInTheDocument()
  })

  it('labels the price in EGP and shows EGP 250 in English (LTR)', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    await user.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr')
    })
    expect(document.documentElement.lang).toBe('en')
    await user.click(screen.getByRole('button', { name: 'Create plan' }))
    expect(screen.getByLabelText('Monthly fee (EGP)')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('piasters')
    // formatMoney renders the English currency as "EGP 250" (code first).
    expect(screen.getByText('EGP 250')).toBeInTheDocument()
  })
})
