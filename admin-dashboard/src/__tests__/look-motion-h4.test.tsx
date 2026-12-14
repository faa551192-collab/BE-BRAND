/**
 * Phase H4 tests — look and motion.
 *
 * Dark mode through design tokens (toggle flips `.dark` on <html> and
 * persists; system preference is honoured on load), Radix Dialog
 * (student detail modal opens and closes with Escape), Radix Tabs
 * (Notifications filter), Sonner toast (creating a student shows a
 * transient confirmation), and reduced motion (the app still renders
 * when the OS asks for less motion). The backend is mocked at the
 * fetch level, as in the other test files.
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
  subscription_status: 'active',
  settings: {},
}

const STUDENTS_PAGE = {
  items: [
    {
      id: 's1',
      organization_id: ORG_ID,
      full_name: 'أحمد محمد',
      phone: '01000000001',
      parent_phone: '01000000002',
      grade_level: 'prep1',
      notes: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const NOTIFICATIONS_PAGE = {
  items: [
    {
      id: 'n1',
      title: 'درجة جديدة',
      body: 'أحمد محمد حصل على 9 من 10',
      type: 'grade_posted',
      is_read: false,
      created_at: '2026-12-08T10:00:00Z',
    },
    {
      id: 'n2',
      title: 'غياب',
      body: 'أحمد محمد غاب عن الحصة',
      type: 'absence',
      is_read: true,
      created_at: '2026-12-08T09:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const calls: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 1 })
    }
    if (url.includes('/notifications')) return jsonResponse(NOTIFICATIONS_PAGE)
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
  await screen.findByRole('link', { name: 'التقارير' })
}

function mockMatchMedia(dark: boolean, reducedMotion = false) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches:
        query === '(prefers-color-scheme: dark)'
          ? dark
          : query === '(prefers-reduced-motion: reduce)'
            ? reducedMotion
            : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  )
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.classList.remove('dark')
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

describe('dark mode (design tokens)', () => {
  it('toggles .dark on <html> and persists the choice', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    await user.click(screen.getByLabelText('الوضع الداكن'))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('be-brand-theme')).toBe('dark')
    await user.click(screen.getByLabelText('الوضع الفاتح'))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem('be-brand-theme')).toBe('light')
  })

  it('defaults to white identity even when the OS prefers dark (owner Dec 14)', async () => {
    mockMatchMedia(true)
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('stays light when the OS prefers light', async () => {
    mockMatchMedia(false)
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })
})

describe('Radix Dialog', () => {
  it('opens the student detail modal and closes it with Escape', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'الطلاب' }))
    await screen.findByText('ابحث عن طلابك، وأضف وعدّل بياناتهم', {}, { timeout: 5000 })
    await user.click(await screen.findByText('أحمد محمد'))
    // Radix Dialog: proper dialog role + focus trap.
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('أولياء الأمور المرتبطون')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Radix Tabs', () => {
  it('switches the notifications filter between All and Unread', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await user.click(screen.getByLabelText('الإشعارات'))
    await user.click(screen.getByRole('menuitem', { name: 'عرض الكل' }))
    await screen.findByText('2 · الإشعارات')
    const unreadTab = screen.getByRole('tab', { name: 'غير مقروءة' })
    const allTab = screen.getByRole('tab', { name: 'عرض الكل' })
    expect(allTab).toHaveAttribute('data-state', 'active')
    await user.click(unreadTab)
    // Re-query: the tab click refetches the list, which replaces the
    // Tabs subtree — the pre-click element reference is stale.
    expect(screen.getByRole('tab', { name: 'غير مقروءة' })).toHaveAttribute('data-state', 'active')
    expect(screen.getByRole('tab', { name: 'عرض الكل' })).toHaveAttribute('data-state', 'inactive')
  })
})

describe('Sonner toast', () => {
  it('shows a transient confirmation when a student is created', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'الطلاب' }))
    await screen.findByText('ابحث عن طلابك، وأضف وعدّل بياناتهم', {}, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /إضافة طالب/ }))
    await user.type(screen.getByLabelText('الاسم الكامل'), 'محمد أحمد')
    await user.click(screen.getByRole('button', { name: 'حفظ الطالب' }))
    expect(await screen.findByText('تمت إضافة الطالب')).toBeInTheDocument()
  })
})

describe('reduced motion', () => {
  it('renders the app when the OS prefers reduced motion', async () => {
    mockMatchMedia(false, true)
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    expect(screen.getByRole('link', { name: 'التقارير' })).toBeInTheDocument()
  })
})
