/**
 * Security gate (Worker D) cheap item: the Organizations members
 * table role dropdowns must show Arabic role labels (roleLabel),
 * never the raw ORGANIZATION_OWNER / TEACHER enum values. The
 * option VALUES stay the raw enum (the API contract is unchanged).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'
const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}
const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'trial',
  settings: {},
}
const MEMBERS = {
  items: [
    {
      user_id: 'user-2',
      email: 'teacher@example.com',
      full_name: 'مدرس تجريبي',
      role: 'TEACHER',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}
const EMPTY_PAGE = { items: [], total: 0, page: 1, per_page: 20 }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) {
      loggedIn = true
      return jsonResponse({ status: 'ok', expires_in: 900 })
    }
    if (url.endsWith('/auth/me'))
      return loggedIn
        ? jsonResponse(ME_OWNER)
        : jsonResponse(
            { error: { code: 'unauthorized', message: 'Authentication required.' } },
            401,
          )
    if (url.includes('/notifications/unread-count'))
      return jsonResponse({ unread_count: 0 })
    if (url.includes('/finance/arrears'))
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    if (url.includes(`/organizations/${ORG_ID}/members`)) return jsonResponse(MEMBERS)
    if (url.includes(`/organizations/${ORG_ID}/branches`))
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 100 })
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/fees')) return jsonResponse(EMPTY_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('members table role labels', () => {
  it('shows Arabic labels, not raw role enums, in role dropdowns', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('name@example.com'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await screen.findByRole('link', { name: 'التقارير' })
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'المنظمات' }))

    // Member row renders; its role select shows Arabic option labels.
    expect(await screen.findByText('الأعضاء', {}, { timeout: 8000 })).toBeInTheDocument()
    expect(await screen.findByText('مدرس تجريبي', {}, { timeout: 8000 })).toBeInTheDocument()
    const options = screen.getAllByRole('option')
    const labels = options.map((o) => o.textContent)
    expect(labels).toContain('صاحب المنظمة')
    expect(labels).toContain('مدرس')
    expect(labels).not.toContain('ORGANIZATION_OWNER')
    expect(labels).not.toContain('TEACHER')
    // Values remain the raw enum for the API.
    const ownerOption = options.find((o) => o.textContent === 'صاحب المنظمة')
    expect((ownerOption as HTMLOptionElement).value).toBe('ORGANIZATION_OWNER')
  })
})
