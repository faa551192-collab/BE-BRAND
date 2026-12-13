/**
 * Money/WhatsApp polish tests:
 * - Paymob entry: a 503 payment_gateway_not_configured flips the
 *   button to an honest disabled state (and is remembered for the
 *   session); a real checkout opens the gateway payment_url.
 * - Password-reset confirm page: missing/invalid token is honest,
 *   short/mismatched passwords never reach the backend, a valid
 *   submit posts { token, new_password } and shows the done state.
 * - Vodafone Cash screenshot guard: >2 MB is refused in place.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PayOnlineButton } from '../components/OnlinePayment'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'
import ResetPassword from '../pages/ResetPassword'
import { LanguageProvider } from '../lib/i18n'
import { _resetOnlinePaymentStateForTests } from '../lib/onlinePayment'

beforeEach(() => _resetOnlinePaymentStateForTests())
afterEach(() => {
  vi.restoreAllMocks()
  _resetOnlinePaymentStateForTests()
})

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/auth/csrf'))
      return jsonResponse(200, { csrf_token: 'test-csrf' })
    return handler(String(url), init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('PayOnlineButton (Paymob entry)', () => {
  it('503 unconfigured -> honest disabled state, remembered', async () => {
    mockFetch(() =>
      jsonResponse(503, {
        error: {
          code: 'payment_gateway_not_configured',
          message: 'Online payments are not configured.',
        },
      }),
    )
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <PayOnlineButton orgId="org-1" feeId="fee-1" />
        <PayOnlineButton orgId="org-1" feeId="fee-2" />
      </LanguageProvider>,
    )
    const buttons = screen.getAllByRole('button', { name: /ادفع بالكارت/ })
    expect(buttons).toHaveLength(2)
    await user.click(buttons[0])
    // Both fees switch to the disabled explanation — no fake link.
    const disabled = await screen.findAllByRole('button', {
      name: /الدفع بالكارت غير مفعّل بعد/,
    })
    expect(disabled).toHaveLength(2)
    expect((disabled[0] as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByText(/ادفع فودافون كاش/).length).toBeGreaterThan(0)
  })

  it('real checkout opens the gateway payment_url in a new tab', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    mockFetch(() =>
      jsonResponse(200, {
        payment_intent_id: 'pi-1',
        fee_id: 'fee-1',
        amount: 15000,
        currency: 'EGP',
        gateway: 'paymob',
        payment_url: 'https://accept.paymob.com/api/acceptance/iframes/1?payment_token=x',
        gateway_order_id: 'ord-1',
      }),
    )
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <PayOnlineButton orgId="org-1" feeId="fee-1" />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: /ادفع بالكارت/ }))
    expect(open).toHaveBeenCalledWith(
      'https://accept.paymob.com/api/acceptance/iframes/1?payment_token=x',
      '_blank',
      'noopener',
    )
  })
})

function passwordInputs() {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="password"]'),
  )
}

function renderReset(path: string) {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  )
}

describe('ResetPassword page', () => {
  it('no token -> honest invalid-link state, no form', () => {
    renderReset('/reset-password')
    expect(screen.getByText(/رابط إعادة التعيين غير صالح/)).toBeTruthy()
    expect(passwordInputs()).toHaveLength(0)
  })

  it('short password is refused before any request', async () => {
    const fetchFn = mockFetch(() => jsonResponse(200, { status: 'ok' }))
    const user = userEvent.setup()
    renderReset('/reset-password?token=abc')
    const [pw, pw2] = passwordInputs()
    await user.type(pw, 'short')
    await user.type(pw2, 'short')
    await user.click(screen.getByRole('button', { name: /حفظ كلمة المرور/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/من 10 أحرف/)
    expect(
      fetchFn.mock.calls.some(([u]) => String(u).includes('password-reset')),
    ).toBe(false)
  })

  it('valid submit posts token + new password and shows done', async () => {
    const fetchFn = mockFetch(() => jsonResponse(200, { status: 'ok' }))
    const user = userEvent.setup()
    renderReset('/reset-password?token=tok-123')
    const [pw, pw2] = passwordInputs()
    await user.type(pw, 'correct-horse-9')
    await user.type(pw2, 'correct-horse-9')
    await user.click(screen.getByRole('button', { name: /حفظ كلمة المرور/ }))
    expect(await screen.findByText(/تم تغيير كلمة المرور/)).toBeTruthy()
    const call = fetchFn.mock.calls.find(([u]) =>
      String(u).includes('/auth/password-reset/confirm'),
    )
    expect(call).toBeTruthy()
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      token: 'tok-123',
      new_password: 'correct-horse-9',
    })
  })

  it('invalid_token from backend -> invalid-link state', async () => {
    mockFetch(() =>
      jsonResponse(400, {
        error: { code: 'invalid_token', message: 'Invalid or expired reset token.' },
      }),
    )
    const user = userEvent.setup()
    renderReset('/reset-password?token=stale')
    const [pw, pw2] = passwordInputs()
    await user.type(pw, 'correct-horse-9')
    await user.type(pw2, 'correct-horse-9')
    await user.click(screen.getByRole('button', { name: /حفظ كلمة المرور/ }))
    expect(await screen.findByText(/رابط إعادة التعيين غير صالح/)).toBeTruthy()
  })
})

describe('Vodafone Cash screenshot guard', () => {
  it('refuses a screenshot over 2 MB in place', async () => {
    mockFetch(() =>
      jsonResponse(200, {
        fee_id: 'fee-1',
        student_id: 's-1',
        status: 'unpaid',
        due_date: null,
        configured: true,
        vodafone_cash_number: '01012345678',
        amount_due_piasters: 15000,
        steps: ['حوّل على الرقم'],
        pending_claim: null,
      }),
    )
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog orgId="org-1" feeId="fee-1" open onClose={() => {}} />
      </LanguageProvider>,
    )
    await screen.findByText('01012345678')
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', {
      type: 'image/png',
    })
    await user.upload(input, big)
    expect(await screen.findByText(/الصورة أكبر من 2 ميجا/)).toBeTruthy()
    expect(screen.queryByText(/big\.png/)).toBeNull()
  })
})
