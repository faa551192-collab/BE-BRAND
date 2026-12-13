/**
 * Teacher trial application page (owner decision Dec 13, 22:47):
 * the free month is by application only — the public /apply form
 * posts identity details, shows the one-time tracking code, and
 * the status check reports pending/approved honestly. Applying
 * never creates an account by itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import TrialApply from '../pages/TrialApply'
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

function renderPage() {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <TrialApply />
      </LanguageProvider>
    </MemoryRouter>,
  )
}

describe('teacher trial application (/apply)', () => {
  it('renders the application form with identity fields', () => {
    mockFetch(() => jsonResponse(200, {}))
    renderPage()
    expect(screen.getByText('التقديم على الشهر المجاني')).toBeTruthy()
    expect(screen.getByLabelText(/الاسم بالكامل/)).toBeTruthy()
    expect(screen.getByLabelText(/عرّفنا بنفسك/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'إرسال الطلب' })).toBeTruthy()
  })

  it('submits and shows the one-time tracking code', async () => {
    const user = userEvent.setup()
    const fetchFn = mockFetch((url) => {
      if (url.includes('/trial-applications'))
        return jsonResponse(201, {
          id: 'app-123',
          status: 'pending',
          status_token: 'secret-token-xyz',
        })
      return jsonResponse(200, {})
    })
    renderPage()
    await user.type(screen.getByLabelText(/الاسم بالكامل/), 'سارة محمود')
    await user.type(screen.getByLabelText(/رقم الموبايل/), '01012345678')
    await user.type(screen.getByLabelText(/المنطقة/), 'شبرا الخيمة')
    await user.type(
      screen.getByLabelText(/البريد الإلكتروني/),
      'sara@example.com',
    )
    await user.type(
      screen.getByLabelText(/كلمة المرور/),
      'Teacher2026!Apply',
    )
    await user.type(screen.getByLabelText(/المادة/), 'لغة إنجليزية')
    await user.click(screen.getByRole('button', { name: 'أولى إعدادي' }))
    await user.type(
      screen.getByLabelText(/عرّفنا بنفسك/),
      'بدرّس في سنتر النور',
    )
    await user.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    expect(await screen.findByText('وصل طلبك')).toBeTruthy()
    expect(screen.getByText(/secret-token-xyz/)).toBeTruthy()
    const posted = fetchFn.mock.calls.find(([url]) =>
      String(url).includes('/trial-applications'),
    )
    expect(posted).toBeTruthy()
    const body = JSON.parse(String(posted?.[1]?.body))
    expect(body.grades).toEqual(['prep1'])
    expect(body.identity_note).toContain('سنتر النور')
  })

  it('status check reports approval with a login link', async () => {
    const user = userEvent.setup()
    mockFetch((url) => {
      if (url.includes('/trial-applications/status'))
        return jsonResponse(200, {
          id: 'app-123',
          status: 'approved',
          submitted_at: '2026-12-13T20:00:00Z',
          reviewed_at: '2026-12-13T21:00:00Z',
          rejection_reason: null,
          login_email: 'sara@example.com',
          organization_name: 'سارة إنجليش',
          organization_slug: 'sara',
        })
      return jsonResponse(200, {})
    })
    renderPage()
    await user.type(screen.getByLabelText(/رقم الطلب/), 'app-123')
    await user.type(screen.getByLabelText(/رمز المتابعة/), 'secret-token-xyz')
    await user.click(screen.getByRole('button', { name: 'معرفة النتيجة' }))
    expect(await screen.findByText(/اتقبل طلبك/)).toBeTruthy()
    expect(screen.getByText('سارة إنجليش')).toBeTruthy()
  })
})
