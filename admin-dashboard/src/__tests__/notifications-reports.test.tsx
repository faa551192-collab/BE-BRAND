/**
 * Notifications & Reports tests (Phase 13, Vitest + React Testing
 * Library, jsdom). The backend is mocked at the fetch level with real
 * API shapes — these tests prove the notification bell shows the unread
 * count, the notifications page lists and marks items read, the reports
 * page shows a student report (with its finance section) and the audit
 * log, and that the student/parent homes show their own fees (the
 * owner-approved RBAC rule 4 change). The real backend is exercised
 * by the smoke check in docs/PHASE13_NOTIFICATIONS_REPORTS.md.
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

const ME_STUDENT = {
  id: 'user-4',
  email: 'student@example.com',
  full_name: 'أحمد محمد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'STUDENT' }],
}

const ME_PARENT = {
  id: 'user-5',
  email: 'parent@example.com',
  full_name: 'والد أحمد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'PARENT' }],
}

const STUDENT_S1 = {
  id: 's1',
  organization_id: ORG_ID,
  full_name: 'أحمد محمد',
  phone: '01000000001',
  parent_phone: '01000000002',
  grade_level: 'prep2',
  notes: null,
  is_active: true,
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-08T10:00:00Z',
}

const STUDENTS_PAGE = {
  items: [STUDENT_S1],
  total: 1,
  page: 1,
  per_page: 100,
}

const GROUPS_PAGE = {
  items: [
    {
      id: 'g1',
      organization_id: ORG_ID,
      teacher_user_id: 'user-2',
      name: 'مجموعة أ',
      grade_level: 'prep2',
      schedule_note: 'السبت 10ص',
      student_count: 1,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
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

const FEES_PAGE = {
  items: [
    {
      id: 'f1',
      organization_id: ORG_ID,
      student_id: 's1',
      student_name: 'أحمد محمد',
      amount: 15000,
      paid: 10000,
      balance: 5000,
      currency: 'EGP',
      due_date: '2026-12-15',
      description: 'رسوم شهر ديسمبر',
      status: 'partial',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const COLLECTION_HISTORY = {
  items: [
    {
      id: 'p1',
      organization_id: ORG_ID,
      fee_id: 'f1',
      student_id: 's1',
      student_name: 'أحمد محمد',
      amount: 10000,
      currency: 'EGP',
      method: 'cash',
      received_by: 'user-1',
      received_at: '2026-12-08T10:00:00Z',
      reversal_of: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  total_collected: 10000,
  page: 1,
  per_page: 10,
}

const STUDENT_REPORT = {
  student: STUDENT_S1,
  groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep2' }],
  attendance: {
    student_id: 's1',
    student_name: 'أحمد محمد',
    present: 2,
    absent: 1,
    late: 0,
    total: 3,
    rate: 0.6667,
  },
  grades: {
    student_id: 's1',
    student_name: 'أحمد محمد',
    exams_taken: 1,
    total_marks: 10,
    total_obtained: 8.5,
    average_percentage: 85,
    exams: [
      {
        exam_id: 'e1',
        title: 'امتحان الرياضيات',
        marks: 8.5,
        total_marks: 10,
        percentage: 85,
      },
    ],
  },
  recent_attendance: [
    {
      id: 'a1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      student_id: 's1',
      student_name: 'أحمد محمد',
      session_date: '2026-12-08',
      status: 'present',
      recorded_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  finance: {
    total_fees: 15000,
    total_paid: 10000,
    total_outstanding: 5000,
    fees: FEES_PAGE.items,
  },
}

const GROUP_REPORT = {
  group: GROUPS_PAGE.items[0],
  roster: [
    {
      student_id: 's1',
      full_name: 'أحمد محمد',
      grade_level: 'prep2',
      attendance_rate: 0.6667,
      attendance_total: 3,
      present: 2,
      absent: 1,
      late: 0,
      exams_taken: 1,
      average_percentage: 85,
    },
  ],
  exams: [
    {
      id: 'e1',
      organization_id: ORG_ID,
      title: 'امتحان الرياضيات',
      group_id: 'g1',
      total_marks: 10,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  finance: { total_fees: 15000, total_paid: 10000, total_outstanding: 5000 },
}

const AUDIT_PAGE = {
  items: [
    {
      id: 'al1',
      organization_id: ORG_ID,
      actor_user_id: 'user-1',
      action: 'fees.created',
      target_type: 'fee',
      target_id: 'f1',
      details: {},
      created_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 50,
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

// Phase 21B: the parent home now reads the full history from the
// student file (GET /teacher/students/{id}/file) instead of the old
// 3-results / 5-records caps — same numbers as STUDENT_REPORT above.
const STUDENT_FILE = {
  student: STUDENT_S1,
  groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep2' }],
  attendance: {
    present: 2,
    absent: 1,
    late: 0,
    total: 3,
    rate_pct: 66.7,
    recent: [
      { session_date: '2026-12-08', status: 'present', group_name: 'مجموعة أ' },
    ],
  },
  exams: [
    {
      exam_id: 'e1',
      title: 'امتحان الرياضيات',
      total_marks: 10,
      exam_date: '2026-12-07',
      marks: 8.5,
    },
  ],
  fees: FEES_PAGE.items,
  homework: [],
  notes: [],
}

const EMPTY_PAGE = { items: [], total: 0, page: 1, per_page: 20 }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(me: typeof ME_OWNER | typeof ME_STUDENT | typeof ME_PARENT) {
  const calls: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 2 })
    }
    if (url.includes('/notifications/read-all')) {
      return jsonResponse({ updated: 2 })
    }
    if (url.includes('/notifications/') && url.includes('/read')) {
      return jsonResponse({ ...NOTIFICATIONS_PAGE.items[0], is_read: true })
    }
    if (url.includes('/notifications')) return jsonResponse(NOTIFICATIONS_PAGE)
    if (url.includes('/reports/students/')) return jsonResponse(STUDENT_REPORT)
    if (url.includes('/teacher/students/') && url.includes('/file')) return jsonResponse(STUDENT_FILE)
    if (url.includes('/reports/groups/')) return jsonResponse(GROUP_REPORT)
    if (url.includes('/audit-logs')) return jsonResponse(AUDIT_PAGE)
    if (url.includes('/me/student')) return jsonResponse(STUDENT_S1)
    if (url.includes('/me/children')) return jsonResponse([STUDENT_S1])
    if (url.includes('/finance/collection-history')) return jsonResponse(COLLECTION_HISTORY)
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) return jsonResponse(FEES_PAGE)
    if (url.includes('/attendance/summary')) {
      return jsonResponse({ items: [STUDENT_REPORT.attendance], total: 1, page: 1, per_page: 1 })
    }
    if (url.includes('/attendance')) {
      return jsonResponse({ items: STUDENT_REPORT.recent_attendance, total: 1, page: 1, per_page: 100 })
    }
    if (url.includes('/exams/summary')) {
      return jsonResponse({ items: [STUDENT_REPORT.grades], total: 1, page: 1, per_page: 1 })
    }
    if (url.includes('/results')) {
      return jsonResponse({
        items: [
          {
            id: 'r1',
            organization_id: ORG_ID,
            exam_id: 'e1',
            exam_date: '2026-12-07',
            student_id: 's1',
            student_name: 'أحمد محمد',
            marks: 8.5,
            total_marks: 10,
            percentage: 85,
            created_at: '2026-12-08T10:00:00Z',
            updated_at: '2026-12-08T10:00:00Z',
          },
        ],
        total: 1,
        page: 1,
        per_page: 5,
      })
    }
    if (url.includes('/learning-materials')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    if (url.includes('/exams')) return jsonResponse(EMPTY_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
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

describe('notification bell', () => {
  it('shows the unread count badge and opens the dropdown with the latest notifications', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    const bell = screen.getByLabelText('الإشعارات')
    expect(within(bell).getByText('2')).toBeInTheDocument()
    await user.click(bell)
    expect(await screen.findByText('درجة جديدة')).toBeInTheDocument()
    expect(screen.getByText('غياب')).toBeInTheDocument()
    // Phase H4: the bell panel is a Radix menu now — "view all" is a
    // menu item that navigates, not a link.
    await user.click(screen.getByRole('menuitem', { name: 'عرض الكل' }))
    expect(await screen.findByText('2 · الإشعارات')).toBeInTheDocument()
  })
})

describe('notifications page', () => {
  it('lists notifications and marks all as read', async () => {
    const { calls } = installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByLabelText('الإشعارات'))
    // Phase H4: the bell panel is a Radix menu now — "view all" is a
    // menu item that navigates, not a link.
    await user.click(screen.getByRole('menuitem', { name: 'عرض الكل' }))
    expect(await screen.findByText('درجة جديدة')).toBeInTheDocument()
    expect(screen.getByText('غياب')).toBeInTheDocument()
    // Three "غير مقروءة" texts: the unread filter button + one chip
    // per unread item. After mark-all, only the filter button remains.
    expect(screen.getAllByText('غير مقروءة')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: /تحديد الكل كمقروء/ }))
    await waitFor(() => {
      expect(calls.some((c) => c.startsWith('POST') && c.includes('/notifications/read-all'))).toBe(true)
    })
    await waitFor(() => {
      expect(screen.queryAllByText('غير مقروءة')).toHaveLength(1)
    })
  })

  it('marks one notification as read on click', async () => {
    const { calls } = installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('link', { name: 'التقارير' })
    await user.click(screen.getByLabelText('الإشعارات'))
    // Phase H4: the bell panel is a Radix menu now — "view all" is a
    // menu item that navigates, not a link.
    await user.click(screen.getByRole('menuitem', { name: 'عرض الكل' }))
    await user.click(await screen.findByRole('button', { name: /درجة جديدة/ }))
    await waitFor(() => {
      expect(calls.some((c) => c.startsWith('PATCH') && c.includes('/notifications/n1/read'))).toBe(true)
    })
  })
})

describe('reports page', () => {
  it('shows a student report with its finance section for the owner', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Phase H3: the bottom nav duplicates the sidebar links — use the
    // sidebar one (students/parents see Reports in both).
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await within(sidebarNav).findByRole('link', { name: 'التقارير' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'التقارير' }))
    // Student selection is a server-side search picker now
    // (3,000-student scale), not a fetch-all <select>.
    await user.click(await screen.findByLabelText('اختر طالب'))
    await user.click(await screen.findByText('أحمد محمد'))
    expect(await screen.findByText('الرسوم')).toBeInTheDocument()
    // Outstanding 50 shows in the summary grid + fee row (bdi-wrapped).
    expect(screen.getAllByText('50 ج.م').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/متوسط الدرجات \(\u20681\u2069\)/)).toBeInTheDocument()
    expect(screen.getByText('امتحان الرياضيات')).toBeInTheDocument()
  })

  it('shows a group report with roster and finance totals', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Phase H3: the bottom nav duplicates the sidebar links — use the
    // sidebar one (students/parents see Reports in both).
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await within(sidebarNav).findByRole('link', { name: 'التقارير' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'التقارير' }))
    await user.click(screen.getByRole('button', { name: /تقرير المجموعة/ }))
    await user.selectOptions(await screen.findByLabelText('اختر مجموعة'), 'g1')
    expect(await screen.findByText('مجموعة أ')).toBeInTheDocument()
    // Unified formatPercent (Intl ar-EG) wraps the % in bidi marks.
    expect(
      screen.getByText(/الحضور 67\u200e%\u200e · المتوسط 85\u200e%\u200e/),
    ).toBeInTheDocument()
  })

  it('shows the audit log tab for the owner', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Phase H3: the bottom nav duplicates the sidebar links — use the
    // sidebar one (students/parents see Reports in both).
    const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    await within(sidebarNav).findByRole('link', { name: 'التقارير' })
    await user.click(within(sidebarNav).getByRole('link', { name: 'التقارير' }))
    await user.click(screen.getByRole('button', { name: /سجل التدقيق/ }))
    // Audit codes render as Arabic labels, never raw: fees.created ->
    // «إضافة رسوم» (AUDIT_ACTION_LABEL in Reports.tsx).
    expect(await screen.findByText('إضافة رسوم')).toBeInTheDocument()
    expect(screen.queryByText('fees.created')).toBeNull()
  })
})

describe('finance visibility for students and parents (Phase 13 rule 4 change)', () => {
  it('student home shows my own fees and payment history', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    expect(await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)).toBeInTheDocument()
    expect(screen.getAllByText('رسومي').length).toBeGreaterThan(0)
    // Phase D: label and amount are separate elements (number once).
    expect((await screen.findAllByText(/المبلغ المتبقي/)).length).toBeGreaterThan(0)
    expect(screen.getAllByText('50 ج.م').length).toBeGreaterThan(0)
    expect(screen.getAllByText('مدفوع').length).toBeGreaterThan(0)
    expect(screen.getAllByText('100 ج.م').length).toBeGreaterThan(0)
    expect(screen.getByText('سجل مدفوعاتي')).toBeInTheDocument()
    // Students see Reports in the nav now, but still never Finance.
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('التقارير')).toBeInTheDocument()
    expect(within(nav).queryByText('المالية')).toBeNull()
  })

  it('parent home shows each child\'s balance badge and fees on expand', async () => {
    installFetch(ME_PARENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'parent@example.com')
    expect(await screen.findByRole('heading', { name: 'أولادي' })).toBeInTheDocument()
    // Money is <bdi>-wrapped inside the badge/row, so match full text.
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'SPAN' && el.textContent?.trim() === 'المتبقي 50 ج.م',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /أحمد محمد/ }))
    expect(await screen.findByText(/رسوم \u2068أحمد محمد\u2069 — المتبقي \u206850 ج\.م\u2069/)).toBeInTheDocument()
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'SPAN' &&
          (el.textContent?.includes('مدفوع 100 ج.م · متبقي 50 ج.م') ?? false),
      ),
    ).toBeInTheDocument()
  })

  it('a student sees their own report on the Reports page', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)
    await user.click(
      within(
        screen.getByRole('navigation', { name: 'القائمة الرئيسية' }),
      ).getByRole('link', { name: 'التقارير' }),
    )
    expect((await screen.findAllByText('رسومي')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/المبلغ المتبقي/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('50 ج.م').length).toBeGreaterThan(0)
  })
})
