/**
 * Phase H1 — Speed tests (Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level with real API shapes.
 *
 * Proves: (1) a cached query serves a revisit with NO second network
 * request; (2) mark-all-read is optimistic — the UI updates before the
 * server answers; (3) a failed mark-all rolls the UI back; (4) the
 * dashboard shows skeleton placeholders while its query is pending.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { useStudents } from '../lib/queries'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

const ORG = { id: ORG_ID, name: 'Center A', slug: 'center-a' }

const STUDENTS_PAGE = {
  items: [
    {
      id: 's1',
      organization_id: ORG_ID,
      full_name: 'أحمد محمد',
      grade_level: 'prep2',
      phone: null,
      parent_phone: null,
      notes: null,
      is_active: true,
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
      organization_id: ORG_ID,
      user_id: 'user-1',
      type: 'grade_posted',
      title: 'درجة جديدة',
      body: 'تم إدخال نتيجة امتحان الرياضيات: أحمد محمد 8.5/10.',
      entity_type: 'exam_result',
      entity_id: 'r1',
      is_read: false,
      read_at: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
    {
      id: 'n2',
      organization_id: ORG_ID,
      user_id: 'user-1',
      type: 'absence',
      title: 'غياب',
      body: 'أحمد محمد غاب عن جلسة 2026-12-08.',
      entity_type: 'attendance',
      entity_id: 'a1',
      is_read: false,
      read_at: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

async function openNotifications(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText('الإشعارات'))
  // Phase H4: the bell panel is a Radix menu now — "view all" is a
  // menu item that navigates, not a link.
  await user.click(screen.getByRole('menuitem', { name: 'عرض الكل' }))
  // Wait for the PAGE itself (not the bell menu, which also shows
  // notification titles and has its own mark-all button): the page
  // header subtitle '2 · الإشعارات' exists only on the page, and the
  // page is lazy-loaded so it arrives after mount.
  await screen.findByText('2 · الإشعارات')
  expect(await screen.findByText('درجة جديدة')).toBeInTheDocument()
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function installFetch(opts: {
  readAll?: ReturnType<typeof deferred<Response>>
} = {}) {
  const calls: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 2 })
    }
    if (url.includes('/notifications/read-all')) {
      if (opts.readAll) return opts.readAll.promise
      return jsonResponse({ updated: 2 })
    }
    if (url.includes('/notifications')) return jsonResponse(NOTIFICATIONS_PAGE)
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

describe('query cache', () => {
  it('serves a revisit from cache with no second network request', async () => {
    const { calls } = installFetch()
    function Probe() {
      const { data } = useStudents(ORG_ID, { page: 1, per_page: 20 })
      return <div>{data ? data.items[0].full_name : 'loading'}</div>
    }
    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    const firstMountCalls = calls.filter((c) => c.includes('/students')).length
    expect(firstMountCalls).toBe(1)
    // Unmount and remount within the 30s stale time: cache serves it.
    unmount()
    render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    expect(calls.filter((c) => c.includes('/students')).length).toBe(1)
  })
})

describe('optimistic mark-all-read', () => {
  it('updates the UI before the server answers', async () => {
    const readAll = deferred<Response>()
    installFetch({ readAll })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await openNotifications(user)
    // Two unread chips (one per item) + the unread filter button.
    expect(screen.getAllByText('غير مقروءة')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: /تحديد الكل كمقروء/ }))
    // The POST is still pending — the chips must already be gone.
    await waitFor(() => {
      expect(screen.queryAllByText('غير مقروءة')).toHaveLength(1)
    })
    readAll.resolve(jsonResponse({ updated: 2 }))
    // And stay gone after the server confirms.
    await waitFor(() => {
      expect(screen.queryAllByText('غير مقروءة')).toHaveLength(1)
    })
  })

  it('rolls back when the server refuses', async () => {
    const readAll = deferred<Response>()
    installFetch({ readAll })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await openNotifications(user)
    expect(screen.getAllByText('غير مقروءة')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: /تحديد الكل كمقروء/ }))
    await waitFor(() => {
      expect(screen.queryAllByText('غير مقروءة')).toHaveLength(1)
    })
    readAll.reject(new Error('network down'))
    // Rollback: the two unread chips come back.
    await waitFor(() => {
      expect(screen.getAllByText('غير مقروءة')).toHaveLength(3)
    })
  })
})

describe('skeletons', () => {
  it('shows skeleton placeholders while the merged home loads', async () => {
    const studentsCall = deferred<Response>()
    const calls: string[] = []
    let loggedIn = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
      if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
      if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
      if (url.includes('/notifications/unread-count')) {
        return jsonResponse({ unread_count: 0 })
      }
      if (url.includes('/teacher/hub')) return jsonResponse({ business: null, today_sessions: [], unscheduled_groups: [], alerts: { late_payers: [], many_absences: [] }, needs_follow_up: [], pending_homework: { count: 0, items: [] }, week_summary: { week_start: '2026-12-05', week_end: '2026-12-11', sessions: 0, attendance_rate_pct: null, collected_piasters: null }, assistants: [] })
      if (url.includes('/students')) return studentsCall.promise
      if (url.includes('/finance/arrears')) {
        return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
      }
      if (url.includes('/fees')) {
        return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
      }
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Dashboard query is pending (students call held) → skeletons show.
    await waitFor(() => {
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0)
    })
    studentsCall.resolve(jsonResponse(STUDENTS_PAGE))
    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    expect(screen.queryAllByTestId('skeleton')).toHaveLength(0)
  })
})
