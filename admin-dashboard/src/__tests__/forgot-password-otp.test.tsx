/**
 * ForgotPasswordPanel — phone-first WhatsApp OTP recovery on login.
 * Pins: uniform no-enumeration step after requesting a code (same
 * neutral sentence whatever the number), wrong code is a generic
 * Arabic error, valid code + new password completes, and the
 * teacher wa.me fallback stays visible.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ForgotPasswordPanel from '../components/ForgotPasswordPanel'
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

function mockFetch(confirmStatus: number) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url)
    if (u.includes('/auth/csrf'))
      return jsonResponse(200, { csrf_token: 'test-csrf' })
    if (u.includes('/auth/otp/password-reset/request'))
      // The backend's uniform body — identical for unknown numbers.
      return jsonResponse(200, {
        status: 'ok',
        message:
          'If this number is linked to an account, a verification ' +
          'code has been sent on WhatsApp.',
      })
    if (u.includes('/auth/otp/password-reset/confirm')) {
      return confirmStatus === 200
        ? jsonResponse(200, { status: 'ok' })
        : jsonResponse(400, {
            error: {
              code: 'invalid_code',
              message: 'Invalid or expired verification code.',
            },
          })
    }
    throw new Error(`unexpected fetch ${u} ${init?.method ?? ''}`)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderPanel() {
  return render(
    <LanguageProvider>
      <ForgotPasswordPanel whatsappHref="https://wa.me/201012345678" />
    </LanguageProvider>,
  )
}

async function requestCode(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('رقم التليفون'), '01012345678')
  await user.click(
    screen.getByRole('button', { name: 'ابعت كود التحقق على واتساب' }),
  )
  // Neutral, no-enumeration sentence — never "code sent to you".
  expect(
    await screen.findByText(/لو الرقم ده مربوط بحساب/),
  ).toBeInTheDocument()
}

describe('ForgotPasswordPanel', () => {
  it('requests a code, then resets with code + new password', async () => {
    const fetchFn = mockFetch(200)
    const user = userEvent.setup()
    renderPanel()
    // Teacher fallback visible from the start.
    expect(
      screen.getByRole('link', { name: 'اطلب المساعدة من المدرس على واتساب' }),
    ).toHaveAttribute('href', 'https://wa.me/201012345678')

    await requestCode(user)
    await user.type(screen.getByLabelText('كود التحقق (6 أرقام)'), '١٢٣٤٥٦')
    await user.type(
      screen.getByLabelText('كلمة المرور الجديدة'),
      'New-Strong-Pass-2026!',
    )
    await user.type(
      screen.getByLabelText('أعد كتابة كلمة المرور الجديدة'),
      'New-Strong-Pass-2026!',
    )
    await user.click(
      screen.getByRole('button', { name: 'عيّن كلمة المرور الجديدة' }),
    )
    expect(
      await screen.findByText(/تم تغيير كلمة المرور/),
    ).toBeInTheDocument()

    const confirmCall = fetchFn.mock.calls.find(([u]) =>
      String(u).includes('/auth/otp/password-reset/confirm'),
    )
    expect(confirmCall).toBeTruthy()
    // Arabic-Indic digits normalized before sending.
    expect(JSON.parse(String(confirmCall?.[1]?.body))).toEqual({
      phone: '01012345678',
      code: '123456',
      new_password: 'New-Strong-Pass-2026!',
    })
  })

  it('wrong code shows the generic Arabic error, stays on code step', async () => {
    mockFetch(400)
    const user = userEvent.setup()
    renderPanel()
    await requestCode(user)
    await user.type(screen.getByLabelText('كود التحقق (6 أرقام)'), '000000')
    await user.type(
      screen.getByLabelText('كلمة المرور الجديدة'),
      'New-Strong-Pass-2026!',
    )
    await user.type(
      screen.getByLabelText('أعد كتابة كلمة المرور الجديدة'),
      'New-Strong-Pass-2026!',
    )
    await user.click(
      screen.getByRole('button', { name: 'عيّن كلمة المرور الجديدة' }),
    )
    expect(
      await screen.findByText(/الكود غير صحيح أو انتهت صلاحيته/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/تم تغيير كلمة المرور/)).toBeNull()
  })

  it('short phone never reaches the backend', async () => {
    const fetchFn = mockFetch(200)
    const user = userEvent.setup()
    renderPanel()
    await user.type(screen.getByLabelText('رقم التليفون'), '0101')
    await user.click(
      screen.getByRole('button', { name: 'ابعت كود التحقق على واتساب' }),
    )
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(
      fetchFn.mock.calls.some(([u]) =>
        String(u).includes('password-reset/request'),
      ),
    ).toBe(false)
  })
})
