/** Money-config readiness card on the Platform page: honest
 * unconfigured/invalid states, masked tail only, no invented
 * subscription price, and the pending-claim confirm action. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ME = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}
const STATS = {
  total_organizations: 1,
  organizations_by_status: { trial: 1 },
  total_users: 2,
  total_students: 3,
  total_groups: 1,
  total_teachers: 1,
  total_payments_received_piasters: 0,
  total_plans: 1,
}
const ORGS = { items: [], total: 0, page: 1, per_page: 20 }
const CONFIG = {
  rails: [
    {
      method: 'vodafone_cash',
      configured: true,
      invalid: false,
      masked_tail: '678',
      link_configured: false,
      env_vars: ['PLATFORM_VODAFONE_CASH_NUMBER'],
    },
    {
      method: 'instapay',
      configured: false,
      invalid: true,
      masked_tail: null,
      link_configured: false,
      env_vars: ['PLATFORM_INSTAPAY_HANDLE', 'PLATFORM_INSTAPAY_LINK'],
    },
  ],
  any_configured: true,
  any_invalid: true,
  card_payments_enabled: false,
  subscription_price_configured: false,
  priced_org_wide_plans: [],
  ready_to_collect: false,
}
const CLAIM = {
  id: 'inv-1',
  organization_id: 'org-1',
  organization_name: 'مركز النور',
  invoice_number: 'SUB-202612-ABC',
  amount_piasters: 10000,
  currency: 'EGP',
  claim_method: 'vodafone_cash',
  claim_reference: 'VC123456',
  claim_status: 'pending_confirmation',
  has_claim_screenshot: false,
  claim_submitted_at: '2026-12-14T00:00:00Z',
  created_at: '2026-12-14T00:00:00Z',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const calls: string[] = []
  let loggedIn = false
  let claims = [CLAIM]
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) {
      loggedIn = true
      return json({ status: 'ok', expires_in: 900 })
    }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? json(ME)
        : json({ error: { code: 'unauthorized', message: 'x' } }, 401)
    }
    if (url.includes('/platform/payment-config')) return json(CONFIG)
    if (url.includes('/payment-claim/confirm')) {
      claims = []
      return json({ ...CLAIM, status: 'paid', claim_status: 'confirmed' })
    }
    if (url.includes('/platform/subscription-invoice-claims')) return json(claims)
    if (url.includes('/platform/stats')) return json(STATS)
    if (url.includes('/platform/organizations')) return json(ORGS)
    if (url.includes('/platform/plans')) return json([])
    if (url.includes('/notifications/unread-count')) return json({ unread_count: 0 })
    return json({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls }
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

describe('money config readiness', () => {
  it('shows masked/invalid/price-missing honestly and confirms a claim', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'admin@platform.example')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))

    expect(await screen.findByText('جاهزية تحصيل الاشتراكات')).toBeInTheDocument()
    expect(screen.getByText(/آخر 3: 678/)).toBeInTheDocument()
    expect(screen.getByText(/القيمة اللي في Railway مش صحيحة/)).toBeInTheDocument()
    expect(screen.getByText(/سعر اشتراك المنصة لسه ما اتحددش/)).toBeInTheDocument()
    expect(screen.getByText(/لسه مش جاهز للتحصيل/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('01012345678')

    expect(await screen.findByText(/مركز النور/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'أكّد الاستلام وجدّد' }))
    await waitFor(() => {
      expect(
        calls.some((c) => c.startsWith('POST') && c.includes('/payment-claim/confirm')),
      ).toBe(true)
    })
    expect(await screen.findByText('مفيش طلبات دفع اشتراك مستنية تأكيد.')).toBeInTheDocument()
  })
})
