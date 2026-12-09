/**
 * Phase H5 tests — quality.
 *
 * ErrorBoundary (a crashing page shows a friendly fallback + retry
 * instead of a blank screen) and axe accessibility checks ("axe" = the
 * automated accessibility checker: missing labels, bad ARIA, empty
 * buttons/links…). Color-contrast is excluded: jsdom has no layout, so
 * axe cannot measure real rendered colors there — contrast is a
 * Playwright/browser check instead.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import axe from 'axe-core'
import App from '../App'
import { ErrorBoundary } from '../components/ErrorBoundary'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

const TOKENS = {
  access_token: 'access',
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 900,
}

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'active',
  settings: {},
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return jsonResponse(TOKENS)
    if (url.endsWith('/auth/me')) return jsonResponse(ME_OWNER)
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    if (url.includes('/notifications')) return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    if (url.includes('/students')) return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    if (url.includes('/finance/arrears')) return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    if (url.includes('/fees')) return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

describe('ErrorBoundary', () => {
  it('shows a friendly fallback when a child crashes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    function Boom(): ReactNode {
      throw new Error('boom-test')
    }
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>
      </MemoryRouter>,
    )
    expect(screen.getByText('حدث خطأ غير متوقع')).toBeInTheDocument()
    expect(screen.getByText('boom-test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument()
    spy.mockRestore()
  })

  it('retry re-renders the child once the crash is gone', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    // A stable flag (not a render counter): React may invoke the render
    // function twice in dev, so a counter would "recover" by itself.
    let shouldThrow = true
    function Flaky() {
      if (shouldThrow) throw new Error('first-render boom')
      return <p>تعافى العرض</p>
    }
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <Flaky />
        </ErrorBoundary>
      </MemoryRouter>,
    )
    expect(screen.getByText('حدث خطأ غير متوقع')).toBeInTheDocument()
    shouldThrow = false
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }))
    expect(await screen.findByText('تعافى العرض')).toBeInTheDocument()
    spy.mockRestore()
  })
})

describe('axe accessibility', () => {
  it('login page has no serious or critical violations', async () => {
    installFetch()
    render(<App />)
    await screen.findByPlaceholderText('name@example.com')
    const results = await axe.run(document.body, {
      rules: { 'color-contrast': { enabled: false } },
    })
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(bad).toEqual([])
  })

  it('dashboard after login has no serious or critical violations', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByPlaceholderText('name@example.com'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await screen.findByRole('link', { name: 'التقارير' })
    const results = await axe.run(document.body, {
      rules: { 'color-contrast': { enabled: false } },
    })
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(bad).toEqual([])
  })
})
