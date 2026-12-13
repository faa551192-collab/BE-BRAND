/**
 * Money/WhatsApp polish tests:
 * - No card payment UI (owner decision Dec 13, 2026): payments are
 *   Vodafone Cash + InstaPay only — the student/parent homes render
 *   no PayOnlineButton and the pay dialog offers no card button.
 *   (components/OnlinePayment + lib/onlinePayment stay dormant.)
 * - Password-reset confirm page: missing/invalid token is honest,
 *   short/mismatched passwords never reach the backend, a valid
 *   submit posts { token, new_password } and shows the done state.
 * - Payment screenshot guard: >2 MB is refused in place.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import ResetPassword from '../pages/ResetPassword'
import { LanguageProvider } from '../lib/i18n'

afterEach(() => {
  vi.restoreAllMocks()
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

describe('no card payment UI (Dec 13)', () => {
  it('student/parent homes import and render no PayOnlineButton', () => {
    for (const page of ['src/pages/StudentHome.tsx', 'src/pages/ParentHome.tsx']) {
      const source = readFileSync(page, 'utf-8')
      expect(source).not.toContain('PayOnlineButton')
      expect(source).not.toContain('OnlinePayment')
    }
  })

  it('pay dialog renders Vodafone/InstaPay choice and no card button', async () => {
    mockFetch(() =>
      jsonResponse(200, {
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
            steps: ['حوّل على الرقم'],
          },
          {
            method: 'instapay',
            configured: true,
            destination: 'teacher@instapay',
            link: null,
            steps: ['حوّل على العنوان'],
          },
        ],
        pending_claim: null,
      }),
    )
    render(
      <LanguageProvider>
        <VodafoneCashPayDialog orgId="org-1" feeId="fee-1" open onClose={() => {}} />
      </LanguageProvider>,
    )
    expect(await screen.findByText('01012345678')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /فودافون كاش/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /إنستاباي/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /ادفع بالكارت/ })).toBeNull()
    expect(screen.queryByText(/Paymob/)).toBeNull()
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

describe('payment screenshot guard', () => {
  it('refuses a screenshot over 2 MB in place', async () => {
    mockFetch(() =>
      jsonResponse(200, {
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
            steps: ['حوّل على الرقم'],
          },
        ],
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
