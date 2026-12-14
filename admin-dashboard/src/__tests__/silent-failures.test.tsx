/**
 * Silent-failure fixes: a failed Platform section must say so (with
 * retry) instead of vanishing / reading as empty; a transient
 * /auth/me failure (5xx/network) must not kick a signed-in user to
 * /login; a saved-English cold start must never render a blank
 * page while the English chunk loads; MCQ correct-answer radios
 * and calendar day cells need real >=48px touch targets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import App from '../App'
import { AuthProvider, ProtectedRoute } from '../lib/auth'
import { LanguageProvider, useLang } from '../lib/i18n'
import McqEditor from '../components/McqEditor'
import { blankQuestion } from '../lib/phase19'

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
const MONEY = {
  mrr_piasters: 36000,
  paid_organizations: 1,
  trial_organizations: 0,
  total_organizations: 1,
  trial_to_paid_conversion_rate: null,
  churned_last_30d: 0,
  churn_rate_30d: null,
  top_paying_organizations: [],
}
const CONFIG = {
  rails: [],
  any_configured: false,
  any_invalid: false,
  card_payments_enabled: false,
  subscription_price_configured: false,
  priced_org_wide_plans: [],
  ready_to_collect: false,
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

describe('platform section silent failures', () => {
  it('a failed money section shows an error + retry, not a vanished card', async () => {
    let loggedIn = false
    let moneyDown = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/login')) {
          loggedIn = true
          return json({ status: 'ok', expires_in: 900 })
        }
        if (url.endsWith('/auth/me'))
          return loggedIn
            ? json(ME)
            : json({ error: { code: 'unauthorized', message: 'x' } }, 401)
        if (url.includes('/platform/money'))
          return moneyDown
            ? json({ error: { code: 'server', message: 'boom' } }, 500)
            : json(MONEY)
        if (url.includes('/platform/payment-config')) return json(CONFIG)
        if (url.includes('/platform/subscription-invoice-claims')) return json([])
        if (url.includes('/platform/stats')) return json(STATS)
        if (url.includes('/platform/organizations'))
          return json({ items: [], total: 0, page: 1, per_page: 20 })
        if (url.includes('/platform/plans')) return json([])
        if (url.includes('/platform/org-health')) return json([])
        if (url.includes('/platform/churn')) return json([])
        if (url.includes('/platform/onboarding')) return json({ stages: {} })
        if (url.includes('/platform/star-teachers')) return json([])
        if (url.includes('/platform/support/tickets'))
          return json({ items: [], total: 0 })
        if (url.includes('/platform/support/grants')) return json([])
        if (url.includes('/platform/abuse'))
          return json({ login_lockouts_24h: 0, flagged_organizations: [] })
        if (url.includes('/platform/announcements')) return json([])
        if (url.includes('/platform/system-health'))
          return json({
            database_ok: true,
            jobs: { failed_count: 0, queued_count: 0, running_count: 0, failed: [] },
            storage: { disk_used_bytes: 0, disk_total_bytes: 0 },
          })
        if (url.includes('/platform/audit-logs'))
          return json({ items: [], total: 0 })
        if (url.includes('/platform/trial-applications'))
          return json({ items: [], total: 0, page: 1, per_page: 50 })
        if (url.includes('/announcements/active')) return json([])
        if (url.includes('/notifications/unread-count'))
          return json({ unread_count: 0 })
        return json({ error: { code: 'not_found', message: 'not found' } }, 404)
      }),
    )
    const user = userEvent.setup()
    render(<App />)
    await user.type(
      await screen.findByPlaceholderText('01012345678'),
      'admin@platform.example',
    )
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))

    // The section heading + an alert + retry must be visible even
    // though /platform/money failed (before: card simply absent).
    const heading = await screen.findByRole('heading', { name: 'المالية' })
    const card = heading.closest('div')
    expect(card).not.toBeNull()
    const retry = await within(card as HTMLElement).findByRole('button', {
      name: 'إعادة المحاولة',
    })
    expect(within(card as HTMLElement).getByRole('alert')).toBeInTheDocument()

    moneyDown = false
    await user.click(retry)
    expect(await screen.findByText('الدخل الشهري المتكرر')).toBeInTheDocument()
  })
})

describe('auth/me transient failure', () => {
  function renderProtected() {
    return render(
      <MemoryRouter initialEntries={['/']}>
        <LanguageProvider>
          <AuthProvider>
            <Routes>
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <p>المحتوى المحمي</p>
                  </ProtectedRoute>
                }
              />
              <Route path="/login" element={<p>صفحة الدخول</p>} />
            </Routes>
          </AuthProvider>
        </LanguageProvider>
      </MemoryRouter>,
    )
  }

  it('5xx on /auth/me shows retry instead of redirecting to login, then recovers', async () => {
    let meDown = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/me'))
          return meDown
            ? json({ error: { code: 'server', message: 'boom' } }, 503)
            : json(ME)
        return json({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )
    const user = userEvent.setup()
    renderProtected()
    const retry = await screen.findByRole('button', { name: 'إعادة المحاولة' })
    expect(screen.queryByText('صفحة الدخول')).not.toBeInTheDocument()
    meDown = false
    await user.click(retry)
    expect(await screen.findByText('المحتوى المحمي')).toBeInTheDocument()
  })

  it('401 on /auth/me still redirects to login (no session)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/refresh'))
          return json({ error: { code: 'unauthorized', message: 'x' } }, 401)
        return json({ error: { code: 'unauthorized', message: 'x' } }, 401)
      }),
    )
    renderProtected()
    expect(await screen.findByText('صفحة الدخول')).toBeInTheDocument()
  })
})

describe('language switch blank page', () => {
  it('saved-English cold start renders content immediately (Arabic fallback), then flips', async () => {
    vi.resetModules()
    const fresh = await import('../lib/i18n')
    localStorage.setItem('be-brand-lang', 'en')
    function Probe() {
      const { t, dir } = fresh.useLang()
      return <p dir={dir}>{t.loading}</p>
    }
    render(
      <fresh.LanguageProvider>
        <Probe />
      </fresh.LanguageProvider>,
    )
    // Synchronously after mount the page must not be blank.
    expect(screen.getByText(/جارٍ التحميل|Loading/)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText('Loading…')).toBeInTheDocument(),
    )
  })
})

describe('touch targets', () => {
  it('MCQ correct-answer radio sits in a >=48px tap label', () => {
    render(
      <LanguageProvider>
        <McqEditor value={[blankQuestion()]} onChange={() => {}} />
      </LanguageProvider>,
    )
    const radios = screen.getAllByRole('radio')
    expect(radios.length).toBeGreaterThan(0)
    for (const radio of radios) {
      const label = radio.closest('label')
      expect(label).not.toBeNull()
      expect(label?.className).toContain('min-h-12')
      expect(label?.className).toContain('min-w-12')
    }
  })

  it('calendar day cells keep >=48px height and reclaim width (tight gap)', async () => {
    // Source-level guard (jsdom has no layout): cells are min-h-12
    // and the 7-column grid uses gap-0.5 so each cell is as wide as
    // a phone allows instead of losing 24px to gaps.
    // @ts-expect-error node builtin in test env
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/pages/Calendar.tsx', 'utf-8') as string
    expect(src).toContain('grid grid-cols-7 gap-0.5')
    expect(src).toContain('min-h-12')
  })
})

// Keep useLang referenced for the probe typing above.
void useLang
