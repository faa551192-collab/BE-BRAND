/**
 * Owner-reported stale-UI bugs (Dec 15):
 *  1. Attendance: the loading skeleton persists under the groups
 *     error (and when there are no groups) — the roster query is
 *     DISABLED until a group is selected, and a disabled React Query
 *     query stays `isPending` forever, so `isPending ? <Skeleton/>`
 *     never clears.
 *  2. Students: deleting a student leaves them in the list until a
 *     manual refresh — the list must drop the row on its own after
 *     the DELETE succeeds, with no page reload / manual refetch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '../lib/i18n'
import Attendance from '../pages/Attendance'
import Students from '../pages/Students'

const ORG_ID = '11111111-1111-1111-1111-111111111111'
const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    org: {
      organizationId: ORG_ID,
      role: 'ORGANIZATION_OWNER',
      membership: { organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' },
    },
    user: { id: 'user-2', email: 'teacher@example.com', full_name: 'مستر' },
    role: 'ORGANIZATION_OWNER',
    assistantJob: null,
    canManageOrg: true,
    canManageStudents: true,
    canSeeFinance: true,
  }),
}))

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const GROUP = {
  id: 'g1', organization_id: ORG_ID, branch_id: 'b1',
  teacher_user_id: 'user-2', name: 'مجموعة أ', grade_level: 'prep1',
  schedule_note: null, student_count: 1,
  created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
}

function student(id: string, name: string) {
  return {
    id, organization_id: ORG_ID, branch_id: 'b1', full_name: name,
    code: null, grade_level: 'prep1', phone: null, parent_phone: null,
    notes: null, photo_url: null, archived_at: null,
    fee_status: null, fee_remaining_piasters: null,
    created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
  }
}

function renderPage(page: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </LanguageProvider>
    </QueryClientProvider>,
  )
}

const skeleton = () =>
  document.querySelector('[role="status"][aria-busy="true"]')

beforeEach(() => {
  localStorage.clear()
  toastMock.success.mockClear()
  toastMock.error.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('Attendance skeleton (bug 1)', () => {
  it('no skeleton under the error when the groups request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
      if (url.includes('/groups'))
        return json({ error: { code: 'boom', message: 'groups down' } }, 500)
      return json({ error: { code: 'not_found', message: 'nf' } }, 404)
    }))
    renderPage(<Attendance />)
    // The groups error + retry is the terminal state…
    expect(
      await screen.findByRole('button', { name: 'إعادة المحاولة' }),
    ).toBeInTheDocument()
    // …so no loading skeleton may remain anywhere on the page.
    await waitFor(() => expect(skeleton()).toBeNull())
  })

  it('no skeleton after load when there are no groups yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
      if (url.includes('/groups'))
        return json({ items: [], total: 0, page: 1, per_page: 50 })
      return json({ error: { code: 'not_found', message: 'nf' } }, 404)
    }))
    renderPage(<Attendance />)
    expect(await screen.findByText('لا توجد مجموعات بعد')).toBeInTheDocument()
    await waitFor(() => expect(skeleton()).toBeNull())
  })

  it('skeleton clears and roster shows once groups + enrollments load', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
      if (url.includes('/enrollments'))
        return json([{
          id: 'en1', group_id: 'g1', student_id: 's1',
          full_name: 'أحمد محمد', grade_level: 'prep1',
          created_at: '2026-12-08T10:00:00Z',
        }])
      if (url.includes('/groups'))
        return json({ items: [GROUP], total: 1, page: 1, per_page: 50 })
      if (url.includes('/students'))
        return json({ items: [student('s1', 'أحمد محمد')], total: 1, page: 1, per_page: 50 })
      return json({ error: { code: 'not_found', message: 'nf' } }, 404)
    }))
    renderPage(<Attendance />)
    expect(await screen.findByText(/أحمد محمد/)).toBeInTheDocument()
    await waitFor(() => expect(skeleton()).toBeNull())
  })
})

describe('Students delete (bug 2)', () => {
  it('deleted student leaves the list without a refresh', async () => {
    let students = [student('s1', 'أحمد محمد'), student('s2', 'سارة علي')]
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
        if (method === 'DELETE' && url.includes('/students/s1')) {
          students = students.filter((s) => s.id !== 's1')
          return json({ status: 'ok' })
        }
        if (url.includes('/branches'))
          return json({
            items: [{ id: 'b1', name: 'Main', is_active: true }],
            total: 1, page: 1, per_page: 50,
          })
        if (url.includes('/groups'))
          return json({ items: [GROUP], total: 1, page: 1, per_page: 50 })
        if (url.includes(`/organizations/${ORG_ID}`))
          return json({ id: ORG_ID, name: 'مركز', is_brand_org: false })
        if (url.includes('/students'))
          return json({
            items: students, total: students.length, page: 1, per_page: 20,
          })
        return json({ items: [], total: 0, page: 1, per_page: 20 })
      },
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderPage(<Students />)

    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    expect(screen.getByText('سارة علي')).toBeInTheDocument()

    // Edit (first row) → delete → confirm.
    await user.click(screen.getAllByRole('button', { name: /تعديل/ })[0])
    await user.click(await screen.findByRole('button', { name: 'حذف الطالب' }))
    await user.click(await screen.findByRole('button', { name: 'تأكيد' }))

    await waitFor(() =>
      expect(screen.queryByText('أحمد محمد')).not.toBeInTheDocument(),
    )
    expect(screen.getByText('سارة علي')).toBeInTheDocument()
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('row drops immediately even when the post-delete refetch hangs/fails', async () => {
    // Invalidation-only removal makes the row's disappearance depend
    // on the background refetch landing. On a slow phone connection
    // (or a failed refetch) the deleted student stays on screen
    // until a manual refresh — the reported bug. The cache itself
    // must drop the row on DELETE success.
    let students = [student('s1', 'أحمد محمد'), student('s2', 'سارة علي')]
    let deleted = false
    vi.stubGlobal('fetch', vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
        if (method === 'DELETE' && url.includes('/students/s1')) {
          deleted = true
          students = students.filter((s) => s.id !== 's1')
          return json({ status: 'ok' })
        }
        if (url.includes('/branches'))
          return json({
            items: [{ id: 'b1', name: 'Main', is_active: true }],
            total: 1, page: 1, per_page: 50,
          })
        if (url.includes('/groups'))
          return json({ items: [GROUP], total: 1, page: 1, per_page: 50 })
        if (url.includes(`/organizations/${ORG_ID}`))
          return json({ id: ORG_ID, name: 'مركز', is_brand_org: false })
        if (url.includes('/students')) {
          if (deleted)
            return json(
              { error: { code: 'boom', message: 'list down' } },
              500,
            )
          return json({
            items: students, total: students.length, page: 1, per_page: 20,
          })
        }
        return json({ items: [], total: 0, page: 1, per_page: 20 })
      },
    ))
    const user = userEvent.setup()
    renderPage(<Students />)

    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /تعديل/ })[0])
    await user.click(await screen.findByRole('button', { name: 'حذف الطالب' }))
    await user.click(await screen.findByRole('button', { name: 'تأكيد' }))

    await waitFor(() =>
      expect(screen.queryByText('أحمد محمد')).not.toBeInTheDocument(),
    )
    expect(screen.getByText('سارة علي')).toBeInTheDocument()
  })
})
