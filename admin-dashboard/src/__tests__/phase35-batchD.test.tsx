// Phase 3.5 Batch D — Recovery / Invite / 2FA UI regression.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))

const apiMock = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({}))
vi.mock('../lib/api', () => ({
  api: (...a: unknown[]) => apiMock(...(a as [])),
  qs: (o: Record<string, unknown>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(o)) if (v != null && v !== '') p.set(k, String(v))
    const s = p.toString(); return s ? `?${s}` : ''
  },
}))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    orgId: 'org-1', role: 'ORGANIZATION_OWNER',
    user: { full_name: 'أحمد محمد', memberships: [{}] },
    isOwner: true, isStudent: false, isParent: false, isTeacher: false,
    canFinance: true, login: vi.fn(),
  }),
}))
let apiState: Record<string, unknown> = { data: null, error: null, errorCode: null, loading: false }
vi.mock('../lib/hooks', () => ({
  useApi: () => ({ ...apiState, reload: vi.fn(async () => {}), setData: vi.fn() }),
}))

import { Invite, Reset } from '../pages/public'
import { ExportsSecurity } from '../pages/deep'

beforeEach(() => { apiMock.mockReset(); apiMock.mockResolvedValue({})
  apiState = { data: null, error: null, errorCode: null, loading: false } })

describe('D1 reset request — conditional wording only', () => {
  it('shows the conditional message, never a sent claim', async () => {
    render(<MemoryRouter><Reset/></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(/رقم الهاتف أو البريد/), '01012345678')
    await userEvent.click(screen.getByRole('button', { name: /طلب تعليمات الاستعادة/ }))
    await waitFor(() => expect(screen.getByText(/إن وُجد حساب بهذا الرقم أو البريد، ستصلك تعليمات الاستعادة/)).toBeInTheDocument())
    expect(screen.queryByText(/تم إرسال/)).not.toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/auth/password-reset/request',
      { method: 'POST', body: { identifier: '01012345678' } })
  })

  it('token mode validates length and match before sending', async () => {
    window.history.replaceState({}, '', '/reset-password?token=abc')
    render(<MemoryRouter><Reset/></MemoryRouter>)
    const fields = screen.getAllByLabelText(/كلمة المرور الجديدة/)
    await userEvent.type(fields[0], 'short')
    await userEvent.type(fields[1], 'short')
    await userEvent.click(screen.getByRole('button', { name: /تعيين كلمة المرور الجديدة/ }))
    await waitFor(() => expect(screen.getByText(/10 أحرف على الأقل/)).toBeInTheDocument())
    expect(apiMock).not.toHaveBeenCalled()
    window.history.replaceState({}, '', '/')
  })
})

describe('D2 invite — states and redeem form', () => {
  it.each([
    ['invite_not_found', /رابط الدعوة غير صحيح/],
    ['invite_expired', /انتهت صلاحية رابط الدعوة/],
    ['invite_used', /استُخدم رابط الدعوة من قبل/],
  ])('distinct message for %s', (code, pattern) => {
    apiState = { data: null, error: 'x', errorCode: code, loading: false }
    render(<MemoryRouter initialEntries={['/invite/tok']}>
      <Routes><Route path="/invite/:token" element={<Invite/>}/></Routes></MemoryRouter>)
    expect(screen.getByText(pattern)).toBeInTheDocument()
  })

  it('redeem form sends consent version and shows success', async () => {
    apiState = { loading: false, error: null, errorCode: null, data: {
      organization_name: 'مركز النور', group_name: 'مجموعة السبت', grade_level: 'prep1',
      consent: { version: 'v-test', text_ar: 'نص الموافقة', text_en: 'Consent text' } } }
    render(<MemoryRouter initialEntries={['/invite/tok']}>
      <Routes><Route path="/invite/:token" element={<Invite/>}/></Routes></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(/اسم الطالب/), 'أحمد محمد')
    await userEvent.type(screen.getByLabelText(/اسم ولي الأمر/), 'محمد أحمد')
    await userEvent.type(screen.getByLabelText(/رقم هاتف ولي الأمر/), '01012345680')
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(screen.getByRole('button', { name: /إتمام التسجيل والانضمام/ }))
    await waitFor(() => expect(screen.getByText(/تم التسجيل بنجاح/)).toBeInTheDocument())
    const call = apiMock.mock.calls.find(c => String(c[0]).includes('/redeem'))
    expect(call?.[1]).toMatchObject({ method: 'POST',
      body: { full_name: 'أحمد محمد', consent_version: 'v-test', consent_accepted: true } })
  })
})

describe('D3 2FA — enroll shows secret/codes once, confirm clears them', () => {
  it('enroll -> QR + codes -> confirm -> codes gone', async () => {
    apiState = { data: { enabled: false, pending: false, eligible: true },
      error: null, errorCode: null, loading: false }
    apiMock.mockImplementation(async (...a: unknown[]) => { const path = a[0] as string
      if (path === '/auth/2fa/enroll') return {
        secret: 'JBSWY3DPEHPK3PXP', qr_svg: '<svg></svg>',
        recovery_codes: ['AAAA-BBBB-CCCC', 'DDDD-EEEE-FFFF'] }
      return {} })
    render(<MemoryRouter><ExportsSecurity/></MemoryRouter>)
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'StrongPass2026!')
    await userEvent.click(screen.getByRole('button', { name: /بدء التفعيل/ }))
    await waitFor(() => expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument(), { timeout: 4000 })
    expect(screen.getByText('AAAA-BBBB-CCCC')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /تنزيل الأكواد/ })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/رمز التأكيد من التطبيق/), '123456')
    await userEvent.click(screen.getByRole('button', { name: /تأكيد وتفعيل/ }))
    await waitFor(() => expect(screen.getByText(/تم تفعيل التحقق بخطوتين/)).toBeInTheDocument())
    expect(screen.queryByText('AAAA-BBBB-CCCC')).not.toBeInTheDocument()
    expect(screen.queryByText('JBSWY3DPEHPK3PXP')).not.toBeInTheDocument()
  })

  it('enabled state offers disable with password + code, no codes shown', () => {
    apiState = { data: { enabled: true, pending: false, eligible: true },
      error: null, errorCode: null, loading: false }
    render(<MemoryRouter><ExportsSecurity/></MemoryRouter>)
    expect(screen.getByRole('button', { name: /تعطيل التحقق بخطوتين/ })).toBeInTheDocument()
    expect(screen.queryByText(/أكواد الاسترداد$/)).not.toBeInTheDocument()
  })
})
