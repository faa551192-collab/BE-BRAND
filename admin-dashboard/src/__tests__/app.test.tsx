/**
 * Admin dashboard tests (Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level: these tests prove the UI renders
 * real API shapes, handles loading/empty/error states, and gates by role.
 * The real backend is exercised by the smoke check in docs/PHASE10_ADMIN_WEB.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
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

const ME_TEACHER = {
  id: 'user-2',
  email: 'teacher@example.com',
  full_name: 'معلم',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'TEACHER' }],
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
    {
      id: 's2',
      organization_id: ORG_ID,
      full_name: 'سارة علي',
      phone: null,
      parent_phone: null,
      grade_level: 'prep2',
      notes: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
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

function installFetch(me: typeof ME_OWNER | typeof ME_TEACHER, opts: { loginOk?: boolean } = {}) {
  const calls: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) {
      if (opts.loginOk === false) {
        return jsonResponse(
          { error: { code: 'unauthorized', message: 'بيانات الدخول غير صحيحة' } },
          401,
        )
      }
      { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/members')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    // Phase 18: the teacher home is one GET /teacher/hub call now;
    // this suite's teacher has no groups, so the hub is empty.
    if (url.includes('/teacher/hub')) {
      return jsonResponse({
        business: {
          expected_piasters: 0,
          collected_piasters: 0,
          remaining_piasters: 0,
          paid_students: 0,
          unpaid_students: 0,
          per_group: [],
          top_unpaid: [],
        },
        today_sessions: [],
        unscheduled_groups: [],
        alerts: { late_payers: [], many_absences: [] },
        needs_follow_up: [],
        pending_homework: { count: 0, items: [] },
        week_summary: {
          week_start: '2026-12-05',
          week_end: '2026-12-11',
          sessions: 0,
          attendance_rate_pct: null,
          collected_piasters: 0,
        },
        assistants: [],
      })
    }
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/groups')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/exams')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/attendance')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('login', () => {
  it('renders the login form', async () => {
    installFetch(ME_OWNER)
    render(<App />)
    expect(await screen.findByPlaceholderText('01012345678')).toBeInTheDocument()
    expect(screen.getByLabelText('كلمة المرور')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /دخول/ })).toBeInTheDocument()
    // Phase 22B: no org in the link -> the neutral platform login,
    // not Be Brand's own cinematic login.
    expect(screen.getByText('أهلًا بيك! سجّل دخولك عشان تتابع دروسك ودرجاتك')).toBeInTheDocument()
  })

  it('shows the backend error on wrong credentials', async () => {
    installFetch(ME_OWNER, { loginOk: false })
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'bad@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'wrong')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    expect(await screen.findByText('بيانات الدخول غير صحيحة')).toBeInTheDocument()
  })

  it('logs in and lands on the dashboard with real student data', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    // Dashboard shows the org stats and the two mocked students.
    expect(await screen.findByText('أحمد محمد', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('سارة علي')).toBeInTheDocument()
  })
})

describe('role gating', () => {
  it('hides the Finance nav item for a TEACHER (finance is OWNER/ADMIN only)', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'teacher@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    // Phase 11: a teacher lands on the teacher workspace (mocked groups are
    // empty, so the empty state shows) — not on the admin dashboard.
    await screen.findByText(/لا توجد مجموعات مرتبطة بك بعد/, {}, { timeout: 5000 })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).queryByText('المالية')).toBeNull()
    expect(within(nav).getByText('الطلاب')).toBeInTheDocument()
  })

  it('shows the Finance nav item for an ORGANIZATION_OWNER', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await screen.findByText('أحمد محمد', {}, { timeout: 5000 })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('المالية')).toBeInTheDocument()
  })
})

describe('students page', () => {
  it('renders the student list from the API and opens the detail view', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await screen.findByText('أحمد محمد', {}, { timeout: 5000 })
    // Phase H3: the bottom nav duplicates the sidebar links — click the
    // sidebar one.
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'الطلاب' }))
    await waitFor(
      () => {
        expect(screen.getByText('ابحث عن طلابك، وأضف وعدّل بياناتهم')).toBeInTheDocument()
      },
      // The Students page is a 261 kB lazy chunk: under full-suite
      // parallelism its transform can exceed waitFor's 1000ms default
      // while React keeps the old tree hidden (display:none) mid-suspense.
      { timeout: 5000 },
    )
    // Open the detail modal for the first student. findByText (not
    // getByText): the page is lazy-loaded and its list is a cached
    // query, so the row arrives after the mount (skeleton first).
    await user.click(await screen.findByText('أحمد محمد', {}, { timeout: 5000 }))
    expect(await screen.findByText('أولياء الأمور المرتبطون')).toBeInTheDocument()
  })

  it('shows the empty state when the API returns no students', async () => {
    const { fetchMock } = installFetch(ME_OWNER)
    let loggedIn = false
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
      if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
      if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
      if (url.includes('/students')) {
        return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
      }
      if (url.includes('/finance/arrears')) {
        return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
      }
      if (url.includes('/fees')) {
        return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
      }
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    })
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    // Phase H3: the bottom nav duplicates the sidebar links.
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(await within(sidebarNav).findByRole('link', { name: 'الطلاب' }))
    expect(await screen.findByText('لسه مفيش حاجة هنا')).toBeInTheDocument()
  })
})

describe('api client', () => {
  it('sends the organization_id selector on list calls', async () => {
    const { calls } = installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await screen.findByText('أحمد محمد', {}, { timeout: 5000 })
    expect(calls.some((c) => c.includes(`/students?`) && c.includes(`organization_id=${ORG_ID}`))).toBe(true)
  })
})
