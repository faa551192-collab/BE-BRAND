/**
 * Phase H3 tests — teacher daily use.
 *
 * Hook Form + Zod with Arabic errors (schema unit tests + the real
 * create form), TanStack Table sorting, virtualized attendance marking
 * (1000 enrollments → only the visible rows in the DOM), the Ctrl+K
 * command palette (role-filtered), 44px touch targets, and the mobile
 * bottom nav. The backend is mocked at the fetch level, as in the
 * other test files.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { studentSchema } from '../lib/studentForm'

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

const ME_STUDENT = {
  id: 'user-4',
  email: 'student@example.com',
  full_name: 'أحمد محمد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'STUDENT' }],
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

const MY_STUDENT = {
  id: 's1',
  organization_id: ORG_ID,
  full_name: 'أحمد محمد',
  grade_level: 'prep2',
  phone: null,
  notes: null,
  is_active: true,
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-08T10:00:00Z',
}

function studentRow(id: string, name: string, grade: string) {
  return {
    id,
    organization_id: ORG_ID,
    full_name: name,
    phone: '01000000001',
    parent_phone: '01000000002',
    grade_level: grade,
    notes: null,
    created_at: '2026-12-08T10:00:00Z',
    updated_at: '2026-12-08T10:00:00Z',
  }
}

const GROUPS_PAGE = {
  items: [
    {
      id: 'g1',
      organization_id: ORG_ID,
      name: 'مجموعة أ',
      grade_level: 'prep3',
      student_count: 1000,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
}

const ENROLLMENTS_1000 = Array.from({ length: 1000 }, (_, i) => ({
  group_id: 'g1',
  student_id: `s${String(i + 1).padStart(4, '0')}`,
  full_name: `طالب ${String(i + 1).padStart(4, '0')}`,
  grade_level: 'prep3',
  enrolled_at: '2026-12-08T10:00:00Z',
}))

// Phase 18: the teacher home is one GET /teacher/hub call now.
const HUB = {
  business: {
    expected_piasters: 0,
    collected_piasters: 0,
    remaining_piasters: 0,
    paid_students: 0,
    unpaid_students: 0,
    per_group: [],
    top_unpaid: [],
  },
  today_sessions: [
    {
      group_id: 'g1',
      name: 'مجموعة أ',
      grade_level: 'prep3',
      start_time: '16:00',
      end_time: '17:00',
      student_count: 1000,
      recorded: false,
    },
  ],
  unscheduled_groups: [],
  alerts: { late_payers: [], many_absences: [] },
  needs_follow_up: [],
  pending_homework: { count: 0, items: [] },
  week_summary: {
    week_start: '2026-12-05',
    week_end: '2026-12-11',
    sessions: 1,
    attendance_rate_pct: null,
    collected_piasters: 0,
  },
  assistants: [],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(
  me: typeof ME_OWNER | typeof ME_TEACHER | typeof ME_STUDENT,
  opts: { students?: unknown[] } = {},
) {
  const calls: string[] = []
  const students = opts.students ?? [
    studentRow('s2', 'سارة علي', 'prep2'),
    studentRow('s1', 'أحمد محمد', 'prep1'),
  ]
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/members')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/teacher/hub')) return jsonResponse(HUB)
    if (url.includes('/me/student')) return jsonResponse(MY_STUDENT)
    if (url.includes('/me/children')) return jsonResponse([MY_STUDENT])
    if (url.includes('/enrollments')) {
      // Bare-array endpoint paginates (page/per_page) like the real
      // backend — returning all 1000 on every page trips the
      // fetchAllBarePages runaway guard.
      const params = new URLSearchParams(url.split('?')[1] ?? '')
      const page = Number(params.get('page') ?? '1')
      const perPage = Number(params.get('per_page') ?? '50')
      return jsonResponse(
        ENROLLMENTS_1000.slice((page - 1) * perPage, page * perPage),
      )
    }
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    if (url.includes('/exams')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/attendance')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 1 })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: students, total: students.length, page: 1, per_page: 20 })
    }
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

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

async function openStudentsPage(user: ReturnType<typeof userEvent.setup>) {
  const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
  await user.click(within(sidebarNav).getByRole('link', { name: 'الطلاب' }))
  await screen.findByText('ابحث عن طلابك، وأضف وعدّل بياناتهم', {}, { timeout: 5000 })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('student form schema (Zod, Arabic errors)', () => {
  it('rejects an empty name with an Arabic message', () => {
    const result = studentSchema.safeParse({
      full_name: '',
      grade_level: 'prep1',
      phone: '',
      parent_phone: '',
      notes: '',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('من فضلك اكتب الاسم الكامل')
    }
  })

  it('rejects a non-numeric phone with an Arabic message', () => {
    const result = studentSchema.safeParse({
      full_name: 'أحمد محمد',
      grade_level: 'prep1',
      phone: 'abc',
      parent_phone: '',
      notes: '',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0].message).toContain('أدخل رقم هاتف صحيحًا: أرقام فقط، من 7 إلى 15 رقمًا')
    }
  })

  it('accepts a valid student', () => {
    const result = studentSchema.safeParse({
      full_name: 'أحمد محمد',
      grade_level: 'prep1',
      phone: '01000000001',
      parent_phone: '',
      notes: '',
    })
    expect(result.success).toBe(true)
  })
})

describe('students page (Hook Form + TanStack Table)', () => {
  it('shows the Arabic name error and sends no POST when submitted empty', async () => {
    const { calls } = installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await openStudentsPage(user)

    await user.click(screen.getByRole('button', { name: /إضافة طالب/ }))
    await screen.findByText('إضافة طالب جديد')
    await user.click(screen.getByRole('button', { name: 'حفظ الطالب' }))
    expect(await screen.findByText('من فضلك اكتب الاسم الكامل')).toBeInTheDocument()
    expect(calls.some((c) => c.startsWith('POST') && c.includes('/students'))).toBe(false)
  })

  it('sorts the loaded page by name when the الاسم header is clicked', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await openStudentsPage(user)

    // Mock order is سارة then أحمد (unsorted).
    await screen.findByText('سارة علي')
    const table = screen.getByRole('table')
    const rowNames = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent ?? '')
    expect(rowNames()[0]).toContain('سارة علي')
    await user.click(screen.getByRole('button', { name: /الاسم/ }))
    await waitFor(() => expect(rowNames()[0]).toContain('أحمد محمد'))
  })
})

describe('attendance marking list (virtualization)', () => {
  it('renders only the visible rows for 1000 enrollments', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'الحضور' }))
    await screen.findByTestId('marking-list')

    const list = screen.getByTestId('marking-list')
    // First student is rendered; a mid-list student is NOT in the DOM.
    expect(within(list).getByText('طالب 0001')).toBeInTheDocument()
    expect(within(list).queryByText('طالب 0500')).toBeNull()
    const renderedRows = list.querySelectorAll('[data-index]').length
    expect(renderedRows).toBeGreaterThan(0)
    expect(renderedRows).toBeLessThan(100)
  })

  it('gives the status buttons a 48px touch target', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'الحضور' }))
    const list = await screen.findByTestId('marking-list')
    const statusButton = within(list).getAllByRole('button', { name: /: حاضر$/ })[0]
    expect(statusButton.className).toContain('min-h-12')
  })
})

describe('command palette (Ctrl+K)', () => {
  it('opens with Ctrl+K, filters, and navigates on Enter', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('heading', { name: 'لوحة التحكم' })

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'البحث السريع' })
    await user.type(screen.getByLabelText('ابحث عن صفحة…'), 'الحضور')
    expect(within(dialog).getByText('الحضور')).toBeInTheDocument()
    expect(within(dialog).queryByText('الطلاب')).toBeNull()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'الحضور' })).toBeInTheDocument()
  })

  it('hides the المنصة item for a TEACHER (SUPER_ADMIN only)', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'البحث السريع' })
    await user.type(screen.getByLabelText('ابحث عن صفحة…'), 'المنصة')
    expect(await screen.findByText('لا توجد نتائج مطابقة لبحثك. جرّب كلمة أخرى.')).toBeInTheDocument()
    expect(within(dialog).queryByText('المنصة')).toBeNull()
  })
})

describe('44px touch targets and mobile bottom nav', () => {
  it('gives the shared Button a 48px minimum height', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await openStudentsPage(user)
    const addButton = screen.getByRole('button', { name: /إضافة طالب/ })
    expect(addButton.className).toContain('min-h-12')
  })

  it('shows the five teacher destinations in the bottom nav for an owner', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('heading', { name: 'لوحة التحكم' })
    const bottomNav = screen.getByRole('navigation', { name: 'التنقل السريع' })
    // Phase 20B: the bottom nav uses the short "الامتحانات" label —
    // the full "الامتحانات والدرجات" crowded the 360px row and got
    // cut off (the sidebar still shows the full label).
    for (const label of ['طلاب', 'مجموعات', 'حضور', 'الامتحانات']) {
      expect(within(bottomNav).getByText(label)).toBeInTheDocument()
    }
    expect(within(bottomNav).queryByText('التقارير')).toBeNull()
  })

  it('shows the student sections + account in the bottom nav for a STUDENT', async () => {
    // Owner decision Dec 13: student sections live in drawer/dock;
    // reports moved to the drawer only.
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    const bottomNav = await screen.findByRole('navigation', { name: 'التنقل السريع' })
    expect(within(bottomNav).queryByText('الطلاب')).toBeNull()
    for (const label of ['نظرة عامة', 'دروسي', 'امتحاناتي', 'رسومي', 'حسابي']) {
      expect(within(bottomNav).getByText(label)).toBeInTheDocument()
    }
    expect(within(bottomNav).queryByText('التقارير')).toBeNull()
  })
})
