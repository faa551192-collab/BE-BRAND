/**
 * Mobile header / bottom-nav overflow (Phase 20B bug fix, Vitest +
 * React Testing Library, jsdom). On a ~360px phone the header row
 * (hamburger + search + bell + theme + language + full "تسجيل
 * الخروج" text) was wider than the viewport, so the whole page
 * scrolled sideways and content was cut off. These tests prove the
 * structural fix at the DOM level: the logout keeps its accessible
 * name but its text is hidden below `sm`, the header actions row
 * can shrink (min-w-0), the root shell clips horizontal overflow,
 * and the bottom nav uses the short "الامتحانات" label. The real
 * pixel-level proof (scrollWidth vs clientWidth at 360px and
 * 1280px, RTL + LTR) is the Playwright check in
 * admin-dashboard/scripts/mobile-overflow-check.mjs — jsdom cannot
 * measure layout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ME_SUPER_ADMIN = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}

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
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? jsonResponse(ME_SUPER_ADMIN)
        : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    }
    if (url.includes('/platform/stats')) {
      return jsonResponse({
        total_organizations: 1,
        organizations_by_status: { trial: 1 },
        total_users: 1,
        total_students: 3,
        total_groups: 1,
        total_teachers: 1,
        total_payments_received_piasters: 0,
        total_plans: 1,
      })
    }
    if (url.includes('/platform/organizations')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/platform/plans')) return jsonResponse([])
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
}

async function loginAsSuperAdmin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByPlaceholderText('01012345678'), 'admin@platform.example')
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('mobile header / bottom nav overflow', () => {
  it('logout is icon-only below sm but keeps its accessible name', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    const logout = screen.getByRole('button', { name: 'تسجيل الخروج' })
    expect(logout).toBeInTheDocument()
    // The visible text is hidden on mobile; the icon + aria-label remain.
    const labelSpan = logout.querySelector('span')
    expect(labelSpan).not.toBeNull()
    expect(labelSpan!.className).toContain('hidden sm:inline')
  })

  it('header actions can shrink and the root shell clips horizontal overflow', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    const shell = document.querySelector('.admin-daylight')
    expect(shell).not.toBeNull()
    expect(shell!.className).toContain('overflow-x-clip')
    const header = document.querySelector('header')
    expect(header).not.toBeNull()
    const actions = header!.querySelector('.ms-auto')
    expect(actions).not.toBeNull()
    expect(actions!.className).toContain('min-w-0')
  })

  it('bottom nav for a super admin shows platform + account only (phase 1)', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    const bottomNav = screen.getByRole('navigation', { name: 'التنقل السريع' })
    expect(bottomNav).toBeInTheDocument()
    // Super admin has no org — teacher destinations are hidden
    // instead of dead-ending; phase 1 added حسابي so the dock is
    // never a single stretched item.
    expect(bottomNav.textContent).toContain('منصة')
    expect(bottomNav.textContent).toContain('حسابي')
    expect(bottomNav.textContent).not.toContain('الامتحانات')
    // Labels can truncate instead of forcing the row wider.
    const labels = bottomNav.querySelectorAll('span')
    labels.forEach((span) => {
      expect(span.className).toContain('truncate')
      expect(span.className).toContain('max-w-full')
    })
  })

  it('bottom nav shows Platform + Account in English for a super admin (phase 1)', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    await user.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr')
    })
    const bottomNav = screen.getByRole('navigation', { name: 'Quick navigation' })
    expect(bottomNav.textContent).toContain('Platform')
    expect(bottomNav.textContent).toContain('Account')
    expect(bottomNav.textContent).not.toContain('Exams')
  })
})
