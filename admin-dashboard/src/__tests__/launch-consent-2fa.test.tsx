/**
 * Launch blockers UI: guardian consent (parent card + staff
 * section) and 2FA (enrollment card + login challenge).
 * Fetch-mocked at the real API contract shapes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '../lib/i18n'
import { AuthProvider } from '../lib/auth'
import { queryClient } from '../lib/queryClient'
import { QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from '../lib/theme'
import { TwoFactorCard } from '../components/TwoFactorCard'
import {
  ParentConsentCard,
  StudentConsentSection,
} from '../components/Consent'
import Login from '../pages/Login'

const CONSENT = {
  version: '2026-12-13-v1',
  text_ar: 'أنا ولي أمر الطالب وأوافق على حفظ بياناته واستخدامها.',
  text_en: 'I am the guardian and I agree.',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
      return handler(url, init)
    },
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  queryClient.clear()
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function wrap(ui: React.ReactNode) {
  return render(<LanguageProvider>{ui}</LanguageProvider>)
}

// --- 2FA enrollment -----------------------------------------------------------

describe('TwoFactorCard', () => {
  it('renders nothing for ineligible accounts', async () => {
    mockFetch(() => json({ enabled: false, pending: false, eligible: false }))
    const { container } = wrap(<TwoFactorCard />)
    await waitFor(() =>
      expect(container.textContent).not.toContain('التحقق بخطوتين'),
    )
  })

  it('enroll shows QR + secret + recovery codes once, confirm needs saved-check + code', async () => {
    let confirmed = false
    mockFetch((url, init) => {
      if (url.includes('/auth/2fa/status')) {
        return json({ enabled: confirmed, pending: !confirmed, eligible: true })
      }
      if (url.includes('/auth/2fa/enroll')) {
        expect(JSON.parse(String(init?.body))).toEqual({
          password: 'secret-password',
        })
        return json({
          secret: 'JBSWY3DPEHPK3PXP',
          otpauth_uri: 'otpauth://totp/Be%20Brand:x?secret=JBSWY3DPEHPK3PXP',
          qr_svg: '<svg><rect width="10" height="10"/></svg>',
          recovery_codes: Array.from({ length: 8 }, (_, i) => `AAAA-000${i}-BBBB`),
        })
      }
      if (url.includes('/auth/2fa/confirm')) {
        const body = JSON.parse(String(init?.body))
        if (body.code !== '123456') {
          return json(
            { error: { code: 'unauthorized', message: 'Invalid code.' } },
            401,
          )
        }
        confirmed = true
        return json({ enabled: true })
      }
      return json({}, 404)
    })
    const { container } = wrap(<TwoFactorCard />)
    const enrollBtn = (await screen.findByRole('button', {
      name: /فعّل التحقق بخطوتين/,
    })) as HTMLButtonElement
    // Enroll is gated on the current password.
    expect(enrollBtn.disabled).toBe(true)
    await userEvent.type(
      screen.getByLabelText(/كلمة المرور الحالية/),
      'secret-password',
    )
    expect(enrollBtn.disabled).toBe(false)
    await userEvent.click(enrollBtn)
    // QR + grouped secret + all 8 recovery codes visible.
    expect(container.querySelector('svg')).not.toBeNull()
    expect(screen.getByText(/JBSW Y3DP/)).toBeTruthy()
    expect(screen.getByText('AAAA-0000-BBBB')).toBeTruthy()
    expect(screen.getByText('AAAA-0007-BBBB')).toBeTruthy()

    const confirmBtn = screen.getByRole('button', {
      name: /تأكيد وتفعيل/,
    }) as HTMLButtonElement
    // Blocked until recovery codes are acknowledged saved.
    expect(confirmBtn.disabled).toBe(true)
    await userEvent.click(screen.getByLabelText(/حفظت أكواد الاسترداد/))
    expect(confirmBtn.disabled).toBe(false)

    // Wrong code -> Arabic error in place, still enrolling.
    await userEvent.type(screen.getByLabelText(/رمز التحقق/), '000000')
    await userEvent.click(confirmBtn)
    expect(await screen.findByText(/الرمز غير صحيح أو منتهي الصلاحية/)).toBeTruthy()

    await userEvent.clear(screen.getByLabelText(/رمز التحقق/))
    await userEvent.type(screen.getByLabelText(/رمز التحقق/), '123456')
    await userEvent.click(confirmBtn)
    expect(
      await screen.findByText(/التحقق بخطوتين مفعّل على حسابك/),
    ).toBeTruthy()
    // Recovery codes are gone after enrollment (shown once).
    expect(screen.queryByText('AAAA-0000-BBBB')).toBeNull()
  })

  it('disable requires password + code', async () => {
    let enabled = true
    const fetchMock = mockFetch((url, init) => {
      if (url.includes('/auth/2fa/status')) {
        return json({ enabled, pending: false, eligible: true })
      }
      if (url.includes('/auth/2fa/disable')) {
        const body = JSON.parse(String(init?.body))
        expect(body.password).toBeTruthy()
        expect(body.code).toBe('123456')
        enabled = false
        return json({ enabled: false })
      }
      return json({}, 404)
    })
    wrap(<TwoFactorCard />)
    await userEvent.click(
      await screen.findByRole('button', { name: /إيقاف التحقق بخطوتين/ }),
    )
    await userEvent.type(
      screen.getByLabelText(/كلمة المرور الحالية/),
      'secret-password',
    )
    await userEvent.type(screen.getByLabelText(/رمز التحقق/), '123456')
    await userEvent.click(
      screen.getByRole('button', { name: /إيقاف التحقق بخطوتين/ }),
    )
    expect(
      await screen.findByText(/التحقق بخطوتين غير مفعّل/),
    ).toBeTruthy()
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/2fa/disable')),
    ).toBe(true)
  })
})

// --- login challenge ------------------------------------------------------------

describe('Login 2FA challenge', () => {
  it('password step stops at the code step, code completes sign-in', async () => {
    let signedIn = false
    mockFetch((url, init) => {
      if (url.includes('/auth/login/totp')) {
        const body = JSON.parse(String(init?.body))
        expect(body.challenge_token).toBe('challenge-123')
        if (body.code !== '123456') {
          return json(
            { error: { code: 'unauthorized', message: 'Invalid code.' } },
            401,
          )
        }
        signedIn = true
        return json({ status: 'ok', expires_in: 900 })
      }
      if (url.includes('/auth/login')) {
        return json({
          status: 'totp_required',
          expires_in: 300,
          challenge_token: 'challenge-123',
        })
      }
      if (url.includes('/auth/me')) {
        if (!signedIn) {
          return json(
            { error: { code: 'unauthorized', message: 'no' } },
            401,
          )
        }
        return json({
          id: 'u1',
          email: 'owner@example.com',
          full_name: 'Owner',
          is_super_admin: false,
          memberships: [],
        })
      }
      if (url.includes('/auth/refresh')) {
        return json(
          { error: { code: 'unauthorized', message: 'no' } },
          401,
        )
      }
      return json({}, 404)
    })
    render(
      <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <Login />
          </MemoryRouter>
        </AuthProvider>
      </LanguageProvider>
      </ThemeProvider>
      </QueryClientProvider>,
    )
    await userEvent.type(
      await screen.findByLabelText(/رقم التليفون/),
      '01012345678',
    )
    await userEvent.type(
      screen.getByLabelText(/^كلمة المرور$/),
      'secret-password',
    )
    await userEvent.click(
      screen.getByRole('button', { name: /تسجيل الدخول|دخول/ }),
    )
    // Code step appears; no session yet.
    expect(await screen.findByText(/خطوة أخيرة: كود التحقق/)).toBeTruthy()
    await userEvent.type(screen.getByLabelText(/رمز التحقق/), '000000')
    await userEvent.click(screen.getByRole('button', { name: /تأكيد ودخول/ }))
    expect(await screen.findByText(/الرمز غير صحيح أو منتهي الصلاحية/)).toBeTruthy()
    await userEvent.clear(screen.getByLabelText(/رمز التحقق/))
    await userEvent.type(screen.getByLabelText(/رمز التحقق/), '123456')
    await userEvent.click(screen.getByRole('button', { name: /تأكيد ودخول/ }))
    await waitFor(() => expect(signedIn).toBe(true))
  })
})

// --- parent consent -------------------------------------------------------------

describe('ParentConsentCard', () => {
  it('missing consent: shows text, validates, grants with version', async () => {
    let granted = false
    mockFetch((url, init) => {
      if (url.includes('/me/consents') && init?.method === 'POST') {
        const body = JSON.parse(String(init?.body))
        expect(body).toEqual({
          student_id: 's1',
          guardian_phone: '01055556666',
          relationship: null,
          consent_version: '2026-12-13-v1',
          consent_accepted: true,
          whatsapp_opt_in: true,
        })
        granted = true
        return json(
          {
            id: 'c1', organization_id: 'org1', student_id: 's1',
            parent_user_id: 'p1', guardian_name: 'Fatma',
            guardian_phone: '01055556666', relationship: null,
            consent_version: '2026-12-13-v1', whatsapp_opt_in: true,
            source: 'parent_account', status: 'granted',
            granted_at: '2026-12-13T10:00:00Z', withdrawn_at: null,
            created_at: '2026-12-13T10:00:00Z',
          },
          201,
        )
      }
      if (url.includes('/me/consents')) {
        return json({
          consent: CONSENT,
          children: [
            {
              student_id: 's1',
              student_name: 'أحمد',
              status: granted ? 'granted' : 'missing',
              consent: granted
                ? {
                    id: 'c1', organization_id: 'org1', student_id: 's1',
                    parent_user_id: 'p1', guardian_name: 'Fatma',
                    guardian_phone: '01055556666', relationship: null,
                    consent_version: '2026-12-13-v1',
                    whatsapp_opt_in: true, source: 'parent_account',
                    status: 'granted',
                    granted_at: '2026-12-13T10:00:00Z',
                    withdrawn_at: null,
                    created_at: '2026-12-13T10:00:00Z',
                  }
                : null,
            },
          ],
        })
      }
      return json({}, 404)
    })
    wrap(<ParentConsentCard orgId="org1" />)
    expect(await screen.findByText(/لا توجد موافقة ولي أمر بعد/)).toBeTruthy()
    expect(screen.getByText(/أنا ولي أمر الطالب وأوافق/)).toBeTruthy()

    // Grant without phone/accept -> in-place Arabic errors, no POST.
    await userEvent.click(screen.getByRole('button', { name: /^أوافق$/ }))
    expect(
      await screen.findByText(/أدخل رقم هاتف صحيحًا لولي الأمر \(11 رقمًا يبدأ بـ 01\)/),
    ).toBeTruthy()
    expect(screen.getByText(/لازم ولي الأمر يوافق/)).toBeTruthy()

    await userEvent.type(
      screen.getByLabelText(/رقم هاتف ولي الأمر/),
      '01055556666',
    )
    await userEvent.click(screen.getByLabelText(/أنا ولي أمر الطالب، وقد قرأت/))
    await userEvent.click(screen.getByLabelText(/رسائل واتساب/))
    await userEvent.click(screen.getByRole('button', { name: /^أوافق$/ }))
    expect(await screen.findByText(/الموافقة موجودة/)).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /سحب الموافقة/ }),
    ).toBeTruthy()
  })
})

// --- staff consent section --------------------------------------------------------

describe('StudentConsentSection', () => {
  it('shows history and records attested in-person consent', async () => {
    let recorded = false
    mockFetch((url, init) => {
      if (url.includes('/consents') && init?.method === 'POST') {
        const body = JSON.parse(String(init?.body))
        expect(body.attested).toBe(true)
        expect(body.consent_version).toBe('2026-12-13-v1')
        recorded = true
        return json(
          {
            id: 'c2', organization_id: 'org1', student_id: 's1',
            parent_user_id: null, guardian_name: body.guardian_name,
            guardian_phone: body.guardian_phone, relationship: null,
            consent_version: '2026-12-13-v1', whatsapp_opt_in: false,
            source: 'staff_recorded', status: 'granted',
            granted_at: '2026-12-13T10:00:00Z', withdrawn_at: null,
            created_at: '2026-12-13T10:00:00Z',
          },
          201,
        )
      }
      if (url.includes('/consents')) {
        return json({
          consent: CONSENT,
          student_id: 's1',
          student_name: 'أحمد',
          status: recorded ? 'granted' : 'missing',
          history: recorded
            ? [
                {
                  id: 'c2', organization_id: 'org1', student_id: 's1',
                  parent_user_id: null, guardian_name: 'فاطمة',
                  guardian_phone: '01055556666', relationship: null,
                  consent_version: '2026-12-13-v1',
                  whatsapp_opt_in: false, source: 'staff_recorded',
                  status: 'granted',
                  granted_at: '2026-12-13T10:00:00Z',
                  withdrawn_at: null,
                  created_at: '2026-12-13T10:00:00Z',
                },
              ]
            : [],
        })
      }
      return json({}, 404)
    })
    wrap(
      <StudentConsentSection orgId="org1" studentId="s1" canWithdraw />,
    )
    expect(await screen.findByText(/لا توجد موافقة مسجلة لهذا الطالب حتى الآن/)).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: /تسجيل موافقة حضورية/ }),
    )
    await userEvent.type(
      screen.getByLabelText(/اسم ولي الأمر بالكامل/),
      'فاطمة',
    )
    await userEvent.type(
      screen.getByLabelText(/رقم هاتف ولي الأمر/),
      '01055556666',
    )
    await userEvent.click(screen.getByLabelText(/وافق ولي الأمر على نص الموافقة الحالي بحضوري/))
    await userEvent.click(
      screen.getByRole('button', { name: /تسجيل موافقة حضورية/ }),
    )
    expect(await screen.findByText(/سجّلها السنتر \(موافقة حضورية\)/)).toBeTruthy()
    expect(screen.getAllByText(/الموافقة موجودة/).length).toBeGreaterThan(0)
  })

  it('is absent (not an error wall) when the backend refuses the role', async () => {
    mockFetch(() =>
      json({ error: { code: 'forbidden', message: 'no' } }, 403),
    )
    const { container } = wrap(
      <StudentConsentSection orgId="org1" studentId="s1" canWithdraw={false} />,
    )
    await waitFor(() =>
      expect(container.textContent).not.toContain('موافقة ولي الأمر'),
    )
  })
})
