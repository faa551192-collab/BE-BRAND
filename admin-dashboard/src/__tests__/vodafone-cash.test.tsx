/**
 * Payment methods + payment privacy (Dec 12 + Dec 13, 2026):
 * - formatEgp/formatMoney render hidden (null) amounts as '—'.
 * - Pay dialog (Vodafone Cash | InstaPay choice) shows the
 *   destination copyable, amount due and steps; a pending claim
 *   reads «قيد التأكيد — لم يُدفع بعد» with its method label.
 * - Claims panel: supervision sees status only (no amount /
 *   reference / confirm buttons); owner sees confirm.
 * Method-choice/settings/invoice coverage lives in
 * payment-methods.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  VodafoneCashClaimsPanel,
  VodafoneCashPayDialog,
} from '../components/VodafoneCash'
import { LanguageProvider } from '../lib/i18n'
import { formatMoney } from '../lib/format'
import { formatEgp } from '../lib/types'

afterEach(() => vi.restoreAllMocks())

function mockFetch(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      for (const [needle, body] of Object.entries(routes)) {
        if (String(url).includes(needle)) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => body,
            text: async () => JSON.stringify(body),
          }
        }
      }
      return {
        ok: false,
        status: 404,
        headers: { get: () => 'application/json' },
        json: async () => ({ error: { code: 'not_found', message: 'no' } }),
        text: async () => '',
      }
    }),
  )
}

describe('hidden amounts', () => {
  it('renders null money as an em dash, never 0', () => {
    expect(formatEgp(null)).toBe('—')
    expect(formatMoney(null)).toBe('—')
    expect(formatEgp(15000)).toContain('150')
  })
})

describe('VodafoneCashPayDialog', () => {
  it('shows number, amount due and steps', async () => {
    mockFetch({
      '/payment-methods': {
        fee_id: 'fee-1',
        student_id: 's-1',
        status: 'unpaid',
        due_date: null,
        amount_due_piasters: 15000,
        methods: [
          {
            method: 'vodafone_cash',
            configured: true,
            destination: '01012345678',
            link: null,
            steps: ['حوّل على الرقم', 'ابعت الرقم المرجعي'],
          },
          {
            method: 'instapay',
            configured: false,
            destination: null,
            link: null,
            steps: [],
          },
        ],
        pending_claim: null,
      },
    })
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog
          orgId="org-1"
          feeId="fee-1"
          open
          onClose={() => {}}
        />
      </LanguageProvider>,
    )
    expect(await screen.findByText('01012345678')).toBeTruthy()
    expect(screen.getByRole('button', { name: /نسخ/ })).toBeTruthy()
    expect(screen.getByText(/حوّل على الرقم/)).toBeTruthy()
    expect(screen.getByText(/إرسال طلب تأكيد الدفع/)).toBeTruthy()
  })

  it('pending claim is honest: not paid yet', async () => {
    mockFetch({
      '/payment-methods': {
        fee_id: 'fee-1',
        student_id: 's-1',
        status: 'unpaid',
        due_date: null,
        amount_due_piasters: 15000,
        methods: [
          {
            method: 'vodafone_cash',
            configured: true,
            destination: '01012345678',
            link: null,
            steps: [],
          },
        ],
        pending_claim: {
          id: 'c-1',
          organization_id: 'org-1',
          fee_id: 'fee-1',
          student_id: 's-1',
          student_name: 'Ahmed',
          method: 'vodafone_cash',
          amount_piasters: 15000,
          transaction_reference: 'REF123',
          has_screenshot: false,
          status: 'pending_confirmation',
          rejection_reason: null,
          payment_id: null,
          created_at: '2026-12-12T00:00:00Z',
          reviewed_at: null,
        },
      },
    })
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog
          orgId="org-1"
          feeId="fee-1"
          open
          onClose={() => {}}
        />
      </LanguageProvider>,
    )
    expect(await screen.findByText(/قيد التأكيد — لم يُدفع بعد/)).toBeTruthy()
    expect(screen.getByText(/طريقة الدفع: فودافون كاش/)).toBeTruthy()
  })
})

describe('VodafoneCashClaimsPanel', () => {
  const claim = {
    id: 'c-1',
    organization_id: 'org-1',
    fee_id: 'fee-1',
    student_id: 's-1',
    student_name: 'Ahmed Ali',
    method: 'vodafone_cash',
    amount_piasters: null,
    transaction_reference: null,
    has_screenshot: false,
    status: 'pending_confirmation',
    rejection_reason: null,
    payment_id: null,
    created_at: '2026-12-12T00:00:00Z',
    reviewed_at: null,
  }

  it('supervision sees who is pending, no amounts, no confirm', async () => {
    mockFetch({ '/finance/payment-claims': [claim] })
    render(
      <LanguageProvider>
        <VodafoneCashClaimsPanel orgId="org-1" isOwner={false} />
      </LanguageProvider>,
    )
    expect(await screen.findByText('Ahmed Ali')).toBeTruthy()
    expect(screen.getByText(/قيد التأكيد/)).toBeTruthy()
    expect(screen.queryByText(/تأكيد الاستلام/)).toBeNull()
    expect(screen.queryByText(/150/)).toBeNull()
  })

  it('owner sees amount, reference and confirm', async () => {
    mockFetch({
      '/finance/payment-claims': [
        { ...claim, amount_piasters: 15000, transaction_reference: 'REF123' },
      ],
    })
    render(
      <LanguageProvider>
        <VodafoneCashClaimsPanel orgId="org-1" isOwner />
      </LanguageProvider>,
    )
    expect(await screen.findByText(/تأكيد الاستلام/)).toBeTruthy()
    expect(screen.getByText(/REF123/)).toBeTruthy()
  })
})
