/**
 * Multi-branch support tests (Phase 17 Step 2, Vitest + React Testing
 * Library, jsdom). The backend is mocked at the fetch level with real
 * API shapes — these tests prove the Organizations page lists branches
 * with the default badge and can create / deactivate / set-default a
 * branch, that the Students page filters by branch and shows the branch
 * column, and that the Groups page offers a branch selector on create
 * and a branch filter on the list. The real backend is exercised by
 * tests/test_branches_phase17.py.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { Branch } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'
const BRANCH_MAIN = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BRANCH_SECOND = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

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

const EMPTY_PAGE = { items: [], total: 0, page: 1, per_page: 20 }

function branchRow(
  id: string,
  name: string,
  isDefault: boolean,
  isActive = true,
): Branch {
  return {
    id,
    organization_id: ORG_ID,
    name,
    address: 'منطي',
    phone: '01000000000',
    is_active: isActive,
    is_default: isDefault,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  }
}

const STUDENTS_PAGE = {
  items: [
    {
      id: 'student-1',
      organization_id: ORG_ID,
      branch_id: BRANCH_MAIN,
      full_name: 'أحمد علي',
      phone: '01011111111',
      parent_phone: '01022222222',
      grade_level: 'prep1',
      notes: null,
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    },
    {
      id: 'student-2',
      organization_id: ORG_ID,
      branch_id: BRANCH_SECOND,
      full_name: 'سارة علي',
      phone: '01033333333',
      parent_phone: '01044444444',
      grade_level: 'prep2',
      notes: null,
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
}

const GROUPS_PAGE = {
  items: [
    {
      id: 'group-1',
      organization_id: ORG_ID,
      branch_id: BRANCH_MAIN,
      teacher_user_id: null,
      name: 'مجموعة السبت',
      grade_level: 'prep1',
      schedule_note: null,
      student_count: 2,
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    },
  ],
  total: 1,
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
  const bodies: Array<Record<string, unknown>> = []
  const branches: Branch[] = [
    branchRow(BRANCH_MAIN, 'الفرع الرئيسي', true),
    branchRow(BRANCH_SECOND, 'فرع شبرا', false),
  ]
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) return jsonResponse(EMPTY_PAGE)
    if (url.includes(`/organizations/${ORG_ID}/subscription`)) {
      return jsonResponse({ error: { code: 'not_found', message: 'no subscription' } }, 404)
    }
    if (url.includes(`/organizations/${ORG_ID}/branches`)) {
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        bodies.push(body)
        const created = branchRow(
          'cccccccc-cccc-cccc-cccc-cccccccccccc',
          String(body.name ?? ''),
          branches.every((b) => !b.is_default),
        )
        branches.push(created)
        return jsonResponse(created, 201)
      }
      const idMatch = url.match(/\/branches\/([^/?]+)/)
      if (idMatch) {
        const branch = branches.find((b) => b.id === idMatch[1])
        if (!branch) return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          bodies.push(body)
          if (body.is_default === true) {
            branches.forEach((b) => {
              b.is_default = false
            })
            branch.is_default = true
          }
          if (typeof body.is_active === 'boolean') branch.is_active = body.is_active
          if (typeof body.name === 'string') branch.name = body.name
          return jsonResponse(branch)
        }
        if (method === 'DELETE') {
          branch.is_active = false
          return jsonResponse({ status: 'ok' })
        }
        return jsonResponse(branch)
      }
      return jsonResponse({ items: branches, total: branches.length, page: 1, per_page: 100 })
    }
    if (url.includes(`/organizations/${ORG_ID}/members`)) return jsonResponse(EMPTY_PAGE)
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls, bodies, branches }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByPlaceholderText('name@example.com'), 'owner@example.com')
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

/** Click a sidebar link — the link also exists in the bottom mobile nav,
 * so scope the query to the sidebar navigation landmark. */
async function goTo(user: ReturnType<typeof userEvent.setup>, name: string) {
  const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
  await user.click(within(sidebarNav).getByRole('link', { name }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('branches on the Organizations page', () => {
  it('lists branches with the default badge', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'المنظمات')
    expect(await screen.findByText(/الفرع الرئيسي/)).toBeInTheDocument()
    expect(screen.getByText(/فرع شبرا/)).toBeInTheDocument()
    expect(screen.getByText('افتراضي')).toBeInTheDocument()
  })

  it('creates a branch from the form', async () => {
    const { bodies } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'المنظمات')
    await screen.findByText(/الفرع الرئيسي/)
    await user.type(screen.getByLabelText('اسم الفرع'), 'فرع منطي')
    await user.click(screen.getByRole('button', { name: 'إضافة فرع' }))
    await waitFor(() => {
      expect(bodies.some((b) => b.name === 'فرع منطي')).toBe(true)
    })
    expect(await screen.findByText('فرع منطي')).toBeInTheDocument()
  })

  it('sets another branch as default', async () => {
    const { bodies } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'المنظمات')
    await screen.findByText(/فرع شبرا/)
    await user.click(screen.getByRole('button', { name: 'تعيين افتراضيًا' }))
    await waitFor(() => {
      expect(bodies.some((b) => b.is_default === true)).toBe(true)
    })
  })

  it('deactivates a non-default branch', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'المنظمات')
    await screen.findByText(/فرع شبرا/)
    // The second branch is non-default, so it has a deactivate button.
    await user.click(screen.getByRole('button', { name: 'إلغاء التفعيل' }))
    await user.click(await screen.findByRole('button', { name: 'تأكيد' }))
    await waitFor(() => {
      expect(
        calls.some((c) => c.startsWith('DELETE') && c.includes('/branches/')),
      ).toBe(true)
    })
  })
})

describe('branch filter and selector on Students and Groups', () => {
  it('students page filters by branch and shows the branch column', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'الطلاب')
    expect(await screen.findByText('أحمد علي', {}, { timeout: 5000 })).toBeInTheDocument()
    // The branch column shows both branch names — each name appears
    // twice (the filter <option> and the table cell). The branches
    // query resolves after the students query; allow the lazy-page
    // wait other tests use (5000ms).
    expect(
      await screen.findAllByText('الفرع الرئيسي', {}, { timeout: 5000 }),
    ).toHaveLength(2)
    expect(screen.getAllByText('فرع شبرا')).toHaveLength(2)
    // Filter to the second branch: the list refetches with branch_id.
    await user.selectOptions(screen.getByLabelText('فلترة حسب الفرع'), BRANCH_SECOND)
    await waitFor(() => {
      expect(calls.some((c) => c.includes(`branch_id=${BRANCH_SECOND}`))).toBe(true)
    })
  })

  it('groups page offers a branch selector on create and a branch filter', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user)
    await screen.findByRole('link', { name: 'التقارير' })
    await goTo(user, 'المجموعات')
    expect(await screen.findByText('مجموعة السبت')).toBeInTheDocument()
    // Branch name in the table cell and in the filter <option>.
    expect(screen.getAllByText('الفرع الرئيسي')).toHaveLength(2)
    // Create form: the branch select offers the default + both branches.
    await user.click(screen.getByRole('button', { name: /إضافة مجموعة/ }))
    const createSelect = screen.getByLabelText('الفرع')
    expect(createSelect).toBeInTheDocument()
    expect(screen.getByText('الفرع الافتراضي')).toBeInTheDocument()
    // Filter to the main branch: the list refetches with branch_id.
    await user.selectOptions(
      screen.getByLabelText('الفرع:'),
      BRANCH_MAIN,
    )
    await waitFor(() => {
      expect(calls.some((c) => c.includes(`branch_id=${BRANCH_MAIN}`))).toBe(true)
    })
  })
})
