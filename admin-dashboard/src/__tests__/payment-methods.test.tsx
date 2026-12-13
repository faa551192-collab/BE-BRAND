/**
 * Payment methods (owner decision Dec 13, 2026): Vodafone Cash +
 * InstaPay only, no card/Paymob UI.
 * - Fee pay dialog: method choice, only configured methods
 *   selectable, InstaPay handle + open-link, claim posts the chosen
 *   method; neither configured → honest empty state.
 * - Settings card: number + handle + link saved in ONE PATCH.
 * - Claims panel: method label per claim.
 * - Subscription invoices: list with pending/paid-receipt states,
 *   pay dialog submits a claim to the platform destinations, and
 *   no card button is rendered anywhere on the page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  VodafoneCashClaimsPanel,
  VodafoneCashPayDialog,
  VodafoneCashSettingsCard,
} from '../components/VodafoneCash'
import Subscription from '../pages/Subscription'
import { AuthProvider } from '../lib/auth'
import { LanguageProvider } from '../lib/i18n'

// unstubAllGlobals (not restoreAllMocks) so the setup.ts
// matchMedia stub keeps its implementation for AnimatedValue.
afterEach(() => vi.unstubAllGlobals())

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

interface Call {
  url: string
  method: string
  body: unknown
}

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body })
    if (String(url).includes('/auth/csrf'))
      return jsonResponse(200, { csrf_token: 'test-csrf' })
    return handler(String(url), init)
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

const BOTH_METHODS = [
  {
    method: 'vodafone_cash',
    configured: true,
    destination: '01012345678',
    link: null,
    steps: ['حوّل على الرقم', 'ابعت الرقم المرجعي'],
  },
  {
    method: 'instapay',
    configured: true,
    destination: 'teacher@instapay',
    link: 'https://ipn.eg/teacher',
    steps: ['حوّل على عنوان إنستاباي', 'ابعت الرقم المرجعي'],
  },
]

function feeView(methods: unknown, pendingClaim: unknown = null) {
  return {
    fee_id: 'fee-1',
    student_id: 's-1',
    status: 'unpaid',
    due_date: null,
    amount_due_piasters: 15000,
    methods,
    pending_claim: pendingClaim,
  }
}

describe('fee pay dialog method choice', () => {
  it('both configured: switch to InstaPay, see handle + link, submit posts method=instapay', async () => {
    const calls = mockFetch((url) => {
      if (url.includes('/fees/fee-1/payment-methods'))
        return jsonResponse(200, feeView(BOTH_METHODS))
      if (url.includes('/fees/fee-1/payment-claims'))
        return jsonResponse(201, {
          id: 'c-9',
          organization_id: 'org-1',
          fee_id: 'fee-1',
          student_id: 's-1',
          student_name: 'Ahmed',
          method: 'instapay',
          amount_piasters: 15000,
          transaction_reference: 'IPN777',
          has_screenshot: false,
          status: 'pending_confirmation',
          rejection_reason: null,
          payment_id: null,
          created_at: '2026-12-13T00:00:00Z',
          reviewed_at: null,
        })
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog orgId="org-1" feeId="fee-1" open onClose={() => {}} />
      </LanguageProvider>,
    )
    // Vodafone Cash is the default selection.
    expect(await screen.findByText('01012345678')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /ادفع بالكارت/ })).toBeNull()

    await user.click(screen.getByRole('radio', { name: /إنستاباي/ }))
    expect(await screen.findByText('teacher@instapay')).toBeTruthy()
    const openLink = screen.getByRole('link', { name: /افتح رابط إنستاباي/ })
    expect(openLink.getAttribute('href')).toBe('https://ipn.eg/teacher')

    await user.type(screen.getByPlaceholderText(/123456789/), 'IPN777')
    await user.click(screen.getByRole('button', { name: /إرسال طلب تأكيد الدفع/ }))

    expect(await screen.findByText(/قيد التأكيد — لم يُدفع بعد/)).toBeTruthy()
    expect(screen.getByText(/طريقة الدفع: إنستاباي/)).toBeTruthy()
    const post = calls.find((c) => c.url.includes('/payment-claims'))
    expect(post?.method).toBe('POST')
    const form = post?.body as FormData
    expect(form.get('method')).toBe('instapay')
    expect(form.get('transaction_reference')).toBe('IPN777')
  })

  it('only InstaPay configured: Vodafone radio disabled, InstaPay selected', async () => {
    mockFetch((url) => {
      if (url.includes('/payment-methods'))
        return jsonResponse(
          200,
          feeView([
            { ...BOTH_METHODS[0], configured: false, destination: null, steps: [] },
            BOTH_METHODS[1],
          ]),
        )
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog orgId="org-1" feeId="fee-1" open onClose={() => {}} />
      </LanguageProvider>,
    )
    expect(await screen.findByText('teacher@instapay')).toBeTruthy()
    const vodafone = screen.getByRole('radio', { name: /فودافون كاش/ }) as HTMLInputElement
    const instapay = screen.getByRole('radio', { name: /إنستاباي/ }) as HTMLInputElement
    expect(vodafone.disabled).toBe(true)
    expect(instapay.checked).toBe(true)
    expect(screen.getByText(/غير مفعّل بعد/)).toBeTruthy()
  })

  it('neither configured: honest empty state, no form', async () => {
    mockFetch((url) => {
      if (url.includes('/payment-methods'))
        return jsonResponse(
          200,
          feeView([
            { ...BOTH_METHODS[0], configured: false, destination: null, steps: [] },
            { ...BOTH_METHODS[1], configured: false, destination: null, link: null, steps: [] },
          ]),
        )
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog orgId="org-1" feeId="fee-1" open onClose={() => {}} />
      </LanguageProvider>,
    )
    expect(
      await screen.findByText(/الدفع بفودافون كاش وإنستاباي غير مفعّل بعد/),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /إرسال طلب تأكيد الدفع/ })).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

describe('payment methods settings card', () => {
  it('saves number + handle + link in one PATCH', async () => {
    const calls = mockFetch((url, init) => {
      if (url.includes('/organizations/org-1/payment-methods')) {
        if ((init?.method ?? 'GET') === 'PATCH') {
          return jsonResponse(200, {
            ...JSON.parse(String(init?.body)),
            vodafone_configured: true,
            instapay_configured: true,
          })
        }
        return jsonResponse(200, {
          vodafone_cash_number: '01012345678',
          instapay_handle: null,
          instapay_link: null,
          vodafone_configured: true,
          instapay_configured: false,
        })
      }
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <VodafoneCashSettingsCard orgId="org-1" />
      </LanguageProvider>,
    )
    const handle = await screen.findByLabelText(/عنوان إنستاباي بتاعك/)
    await user.type(handle, 'teacher@instapay')
    await user.type(
      screen.getByLabelText(/رابط إنستاباي/),
      'https://ipn.eg/teacher',
    )
    await user.click(screen.getByRole('button', { name: /حفظ طرق الدفع/ }))

    const patch = calls.find((c) => c.method === 'PATCH')
    expect(patch?.url).toContain('/organizations/org-1/payment-methods')
    expect(JSON.parse(String(patch?.body))).toEqual({
      vodafone_cash_number: '01012345678',
      instapay_handle: 'teacher@instapay',
      instapay_link: 'https://ipn.eg/teacher',
    })
  })
})

describe('claims panel method label', () => {
  it('shows InstaPay label on an InstaPay claim', async () => {
    mockFetch((url) => {
      if (url.includes('/finance/payment-claims'))
        return jsonResponse(200, [
          {
            id: 'c-2',
            organization_id: 'org-1',
            fee_id: 'fee-1',
            student_id: 's-1',
            student_name: 'Mona',
            method: 'instapay',
            amount_piasters: null,
            transaction_reference: null,
            has_screenshot: false,
            status: 'pending_confirmation',
            rejection_reason: null,
            payment_id: null,
            created_at: '2026-12-13T00:00:00Z',
            reviewed_at: null,
          },
        ])
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    render(
      <LanguageProvider>
        <VodafoneCashClaimsPanel orgId="org-1" isOwner={false} />
      </LanguageProvider>,
    )
    expect(await screen.findByText('Mona')).toBeTruthy()
    expect(screen.getByText('إنستاباي')).toBeTruthy()
  })
})

describe('subscription invoices', () => {
  const ORG_ID = 'org-1'
  const INVOICES = [
    {
      id: 'inv-1',
      invoice_number: 'INV-100',
      status: 'open',
      amount_piasters: 29900,
      provider: null,
      receipt_number: null,
      claim_method: null,
      claim_reference: null,
      claim_status: null,
      claim_rejection_reason: null,
      has_claim_screenshot: false,
    },
    {
      id: 'inv-2',
      invoice_number: 'INV-99',
      status: 'paid',
      amount_piasters: 29900,
      provider: 'instapay',
      receipt_number: 'RCPT-9',
      claim_method: 'instapay',
      claim_reference: 'IPN1',
      claim_status: 'confirmed',
      claim_rejection_reason: null,
      has_claim_screenshot: false,
    },
    {
      id: 'inv-3',
      invoice_number: 'INV-101',
      status: 'open',
      amount_piasters: 29900,
      provider: null,
      receipt_number: null,
      claim_method: 'vodafone_cash',
      claim_reference: 'REF9',
      claim_status: 'pending_confirmation',
      claim_rejection_reason: null,
      has_claim_screenshot: false,
    },
  ]

  it('lists invoices, paid receipt, pending claim; pay dialog submits; no card button', async () => {
    const calls = mockFetch((url) => {
      if (url.includes('/auth/me'))
        return jsonResponse(200, {
          id: 'user-1',
          email: 'owner@example.com',
          full_name: 'المالك',
          is_super_admin: false,
          memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
        })
      if (url.includes('/subscription/invoices/inv-1/payment-methods'))
        return jsonResponse(200, {
          invoice_id: 'inv-1',
          amount_piasters: 29900,
          status: 'open',
          methods: [
            {
              method: 'vodafone_cash',
              configured: true,
              destination: '01099998888',
              link: null,
              steps: ['حوّل على رقم المنصة'],
            },
            {
              method: 'instapay',
              configured: true,
              destination: 'platform@instapay',
              link: null,
              steps: ['حوّل على عنوان المنصة'],
            },
          ],
          claim: null,
        })
      if (url.includes('/subscription/invoices/inv-1/payment-claim'))
        return jsonResponse(201, {
          method: 'instapay',
          reference: 'IPN555',
          status: 'pending_confirmation',
          rejection_reason: null,
        })
      if (url.includes('/subscription/invoices'))
        return jsonResponse(200, INVOICES)
      if (url.includes('/pricing'))
        return jsonResponse(200, {
          organization_id: ORG_ID,
          prices: {
            prep1: { override_piasters: null, effective_piasters: 13000, source: 'platform_default' },
            prep2: { override_piasters: null, effective_piasters: 13000, source: 'platform_default' },
            prep3: { override_piasters: null, effective_piasters: 15000, source: 'platform_default' },
          },
        })
      if (url.includes('/subscription'))
        return jsonResponse(200, {
          id: 'sub-1',
          organization_id: ORG_ID,
          plan_id: 'plan-1',
          plan_name: 'Growth',
          plan_slug: 'growth',
          plan_grade_level: null,
          status: 'active',
          effective_status: 'active',
          provider: 'instapay',
          trial_ends_at: null,
          current_period_start: '2026-12-01T00:00:00Z',
          current_period_end: '2027-01-01T00:00:00Z',
          cancelled_at: null,
          trial_days_left: null,
          usage: {},
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        })
      return jsonResponse(404, { error: { code: 'not_found', message: 'no' } })
    })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <Subscription />
          </AuthProvider>
        </QueryClientProvider>
      </LanguageProvider>,
    )

    expect(
      await screen.findByRole('heading', { name: /فواتير الاشتراك/ }),
    ).toBeTruthy()
    expect(await screen.findByText('INV-100')).toBeTruthy()
    // Paid invoice: provider + receipt number.
    expect(screen.getByText(/RCPT-9/)).toBeTruthy()
    // Pending claim invoice is honest and offers no second pay button.
    expect(screen.getByText(/قيد التأكيد — لم يُدفع بعد/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /ادفع الفاتورة/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /ادفع بالكارت/ })).toBeNull()

    await user.click(screen.getByRole('button', { name: /ادفع الفاتورة/ }))
    expect(await screen.findByText('01099998888')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: /إنستاباي/ }))
    expect(await screen.findByText('platform@instapay')).toBeTruthy()
    await user.type(screen.getByPlaceholderText(/123456789/), 'IPN555')
    await user.click(screen.getByRole('button', { name: /إرسال طلب تأكيد الدفع/ }))

    // Paid-invoice row + the just-submitted dialog claim both read it.
    expect(
      (await screen.findAllByText(/طريقة الدفع: إنستاباي/)).length,
    ).toBeGreaterThanOrEqual(2)
    const post = calls.find((c) => c.url.includes('/payment-claim'))
    expect(post?.method).toBe('POST')
    const form = post?.body as FormData
    expect(form.get('method')).toBe('instapay')
    expect(form.get('transaction_reference')).toBe('IPN555')
  })
})
