/**
 * Phase 21B tests (Vitest + React Testing Library, jsdom) — the
 * backend is mocked at the fetch level with real API shapes:
 * - Reports: group-vs-group comparison tab, at-risk tab, and the
 *   printable grade card with its manual WhatsApp share link.
 * - ParentHome: the expanded child card shows the FULL history
 *   (all attendance records, all grades, all fees) from the
 *   student file, not the old 3-results / 5-records caps.
 * - Dashboard: money at a glance, today's sessions, quick alerts,
 *   pending homework, the 4-week chart, top 3 students, the
 *   needs-attention list, and quick-action shortcuts.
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
  branch_id: 'b1',
  full_name: 'أحمد محمد',
  phone: '01000000001',
  parent_phone: '01000000002',
  grade_level: 'prep2',
  notes: null,
  code: 'A101',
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
      branch_id: 'b1',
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

const STUDENT_REPORT = {
  student: STUDENT_S1,
  groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep2' }],
  attendance: {
    student_id: 's1',
    full_name: 'أحمد محمد',
    present: 2,
    absent: 1,
    late: 0,
    total: 3,
    rate: 0.6667,
  },
  grades: {
    student_id: 's1',
    full_name: 'أحمد محمد',
    exams_taken: 1,
    total_marks: 10,
    total_obtained: 8,
    average_percentage: 80,
    exams: [
      {
        exam_id: 'e1',
        title: 'امتحان الوحدة 1',
        marks: 8,
        total_marks: 10,
        percentage: 80,
      },
    ],
  },
  recent_attendance: [],
  finance: {
    total_fees: 15000,
    total_paid: 10000,
    total_outstanding: 5000,
    fees: FEES_PAGE.items,
  },
}

const COMPARE = [
  {
    group_id: 'g1',
    group_name: 'مجموعة أ',
    grade_level: 'prep2',
    student_count: 2,
    attendance_rate_pct: 100,
    average_percentage: 80,
    exams_taken: 1,
    finance: { total_fees: 30000, total_paid: 20000, total_outstanding: 10000 },
  },
  {
    group_id: 'g2',
    group_name: 'مجموعة ب',
    grade_level: 'prep1',
    student_count: 1,
    attendance_rate_pct: 50,
    average_percentage: null,
    exams_taken: 0,
    finance: { total_fees: 15000, total_paid: 0, total_outstanding: 15000 },
  },
]

const AT_RISK = [
  {
    student_id: 's1',
    full_name: 'أحمد محمد',
    grade_level: 'prep2',
    attendance_rate: 0.5,
    attendance_total: 4,
    present: 2,
    absent: 2,
    exams_taken: 1,
    average_percentage: 40,
    reasons: ['low_attendance', 'low_grades'],
  },
]

const HUB = {
  business: {
    expected_piasters: 30000,
    collected_piasters: 20000,
    remaining_piasters: 10000,
    paid_students: 1,
    unpaid_students: 1,
    per_group: [],
    top_unpaid: [],
  },
  today_sessions: [
    {
      group_id: 'g1',
      name: 'مجموعة أ',
      grade_level: 'prep2',
      start_time: '16:00',
      end_time: '17:30',
      student_count: 1,
      recorded: false,
    },
  ],
  unscheduled_groups: [],
  alerts: {
    late_payers: [
      {
        student_id: 's1',
        full_name: 'أحمد محمد',
        code: 'A101',
        balance_piasters: 5000,
        days_overdue: 3,
      },
    ],
    many_absences: [
      { student_id: 's1', full_name: 'أحمد محمد', code: 'A101', absences_30d: 4 },
    ],
  },
  needs_follow_up: [],
  pending_homework: {
    count: 1,
    items: [
      {
        homework_id: 'hw1',
        title: 'واجب الوحدة 1',
        group_name: 'مجموعة أ',
        due_date: '2026-12-12',
        ungraded_count: 2,
      },
    ],
  },
  week_summary: {
    week_start: '2026-12-05',
    week_end: '2026-12-11',
    sessions: 3,
    attendance_rate_pct: 83.3,
    collected_piasters: 5000,
  },
  assistants: [],
}

const TREND = {
  weeks: [
    { week_start: '2026-11-14', week_end: '2026-11-20', attendance_rate_pct: 80, sessions: 5, collected_piasters: 10000 },
    { week_start: '2026-11-21', week_end: '2026-11-27', attendance_rate_pct: 90, sessions: 5, collected_piasters: 20000 },
    { week_start: '2026-11-28', week_end: '2026-12-04', attendance_rate_pct: 75, sessions: 4, collected_piasters: 0 },
    { week_start: '2026-12-05', week_end: '2026-12-11', attendance_rate_pct: 100, sessions: 2, collected_piasters: 5000 },
  ],
  top_students: [
    { student_id: 's1', full_name: 'أحمد محمد', attendance_rate_pct: 100, sessions: 2, average_percentage: 85 },
  ],
}

const ATTENTION = {
  groups_without_video: [{ group_id: 'g1', group_name: 'مجموعة أ', grade_level: 'prep2' }],
  students_without_fees: [{ student_id: 's2', full_name: 'سارة أحمد', grade_level: 'prep1' }],
  ungraded_exams: [
    { exam_id: 'e1', title: 'امتحان الوحدة 1', group_id: 'g1', group_name: 'مجموعة أ', missing_count: 2 },
  ],
}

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
      { session_date: '2026-12-01', status: 'present', group_name: 'مجموعة أ' },
      { session_date: '2026-12-03', status: 'absent', group_name: 'مجموعة أ' },
      { session_date: '2026-12-08', status: 'present', group_name: 'مجموعة أ' },
    ],
  },
  exams: [
    { exam_id: 'e1', title: 'امتحان الوحدة 1', total_marks: 10, exam_date: '2026-12-05', marks: 8 },
    { exam_id: 'e2', title: 'امتحان الوحدة 2', total_marks: 10, exam_date: '2026-12-09', marks: 9 },
  ],
  fees: [
    FEES_PAGE.items[0],
    {
      id: 'f2',
      organization_id: ORG_ID,
      student_id: 's1',
      student_name: 'أحمد محمد',
      amount: 15000,
      paid: 15000,
      balance: 0,
      currency: 'EGP',
      due_date: '2026-11-15',
      description: 'رسوم شهر نوفمبر',
      status: 'paid',
      created_at: '2026-11-08T10:00:00Z',
      updated_at: '2026-11-08T10:00:00Z',
    },
  ],
  homework: [],
  notes: [],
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

const SUBSCRIPTION = {
  id: 'sub1',
  organization_id: ORG_ID,
  plan_id: 'p1',
  plan_name: 'Growth',
  plan_slug: 'growth',
  plan_grade_level: null,
  status: 'active',
  effective_status: 'active',
  provider: 'manual',
  trial_ends_at: null,
  current_period_start: null,
  current_period_end: null,
  cancelled_at: null,
  trial_days_left: null,
  usage: {},
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-08T10:00:00Z',
}

const EMPTY_PAGE = { items: [], total: 0, page: 1, per_page: 20 }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(me: typeof ME_OWNER | typeof ME_PARENT) {
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes('/notifications/unread-count')) return jsonResponse({ unread_count: 0 })
    if (url.includes('/reports/groups/compare')) return jsonResponse(COMPARE)
    if (url.includes('/reports/at-risk')) return jsonResponse(AT_RISK)
    if (url.includes('/reports/weekly-trend')) return jsonResponse(TREND)
    if (url.includes('/reports/attention')) return jsonResponse(ATTENTION)
    if (url.includes('/reports/students/')) return jsonResponse(STUDENT_REPORT)
    if (url.includes('/teacher/hub')) return jsonResponse(HUB)
    if (url.includes('/teacher/students/') && url.includes('/file')) return jsonResponse(STUDENT_FILE)
    if (url.includes(`/organizations/${ORG_ID}/subscription`)) return jsonResponse(SUBSCRIPTION)
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/me/children')) return jsonResponse([STUDENT_S1])
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) return jsonResponse(FEES_PAGE)
    if (url.includes('/homework')) return jsonResponse(EMPTY_PAGE)
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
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

describe('reports: group comparison + at-risk', () => {
  it('compares groups side by side with attendance, grades and money', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await user.click(await screen.findByRole('link', { name: 'التقارير' }))
    await user.click(await screen.findByRole('button', { name: 'مقارنة المجموعات' }))
    expect(await screen.findByText(/مجموعة أ/)).toBeInTheDocument()
    expect(screen.getByText(/مجموعة ب/)).toBeInTheDocument()
    // Attendance 100% / 50% and the 80% average of group A.
    // Unified formatPercent (Intl ar-EG) wraps the % in bidi marks.
    expect(screen.getAllByText('100\u200e%\u200e').length).toBeGreaterThan(0)
    expect(screen.getByText('50\u200e%\u200e')).toBeInTheDocument()
    expect(screen.getByText('80\u200e%\u200e')).toBeInTheDocument()
  })

  it('flags at-risk students with the reason shown', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await user.click(await screen.findByRole('link', { name: 'التقارير' }))
    await user.click(await screen.findByRole('button', { name: 'طلاب يحتاجون إلى متابعة' }))
    expect(await screen.findByText('أحمد محمد')).toBeInTheDocument()
    expect(screen.getByText(/حضور أقل من 75%/)).toBeInTheDocument()
    expect(screen.getByText(/متوسط أقل من 50٪/)).toBeInTheDocument()
  })

  it('opens the printable grade card with a manual WhatsApp share link', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await user.click(await screen.findByRole('link', { name: 'التقارير' }))
    await user.click(await screen.findByLabelText('اختر طالب'))
    await user.click(await screen.findByText('أحمد محمد'))
    expect(await screen.findByText('امتحان الوحدة 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'طباعة بطاقة الدرجات' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('بطاقة درجات الطالب')).toBeInTheDocument()
    expect(within(dialog).getByText('#A101')).toBeInTheDocument()
    expect(within(dialog).getByText('امتحان الوحدة 1')).toBeInTheDocument()
    // Manual wa.me link to the parent phone (01000000002 -> 201000000002).
    const waLink = within(dialog).getByRole('link', { name: 'شارك التقرير مع ولي الأمر' })
    expect(waLink.getAttribute('href')).toContain('wa.me/201000000002')
  })
})

describe('parent home: full history', () => {
  it('shows ALL attendance records, grades and fees for the child', async () => {
    installFetch(ME_PARENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'parent@example.com')
    // The parent lands on their home; the child card is there.
    await user.click(await screen.findByRole('button', { name: /أحمد محمد/ }))
    // All three attendance records (the old page capped at 5, but
    // the point is the full list renders — here 3 of 3).
    // Step 5: dates render localized (01/12/2026), not raw ISO.
    expect(await screen.findByText(/01.?\/12.?\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/03.?\/12.?\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/08.?\/12.?\/2026/)).toBeInTheDocument()
    // Both exams, with titles (the old page showed dates only).
    expect(screen.getByText(/امتحان الوحدة 1/)).toBeInTheDocument()
    expect(screen.getByText(/امتحان الوحدة 2/)).toBeInTheDocument()
    // Both fees, with their descriptions.
    expect(screen.getByText(/رسوم شهر ديسمبر/)).toBeInTheDocument()
    expect(screen.getByText(/رسوم شهر نوفمبر/)).toBeInTheDocument()
  })
})

describe('merged staff home additions', () => {
  it('shows money, sessions, alerts, homework, the 4-week chart, top students and attention', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    // Money at a glance.
    expect(await screen.findByText('ملخص الرسوم والمدفوعات', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText('نظرة سريعة على الرسوم')).toBeNull()
    // Quick actions.
    expect(await screen.findByText('إجراءات سريعة', {}, { timeout: 5000 })).toBeInTheDocument()
    // Today's sessions.
    expect(await screen.findByText('حصص اليوم', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getAllByText(/مجموعة أ/).length).toBeGreaterThan(0)
    // Quick alerts (late payer + many absences).
    expect(await screen.findByText('تنبيهات سريعة', {}, { timeout: 5000 })).toBeInTheDocument()
    // Pending homework.
    expect(await screen.findByText('واجبات بانتظار التصحيح', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('واجب الوحدة 1')).toBeInTheDocument()
    // 4-week chart + top students.
    expect(await screen.findByText('آخر 4 أسابيع', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('أفضل 3 طلاب هذا الأسبوع', {}, { timeout: 5000 })).toBeInTheDocument()
    // Needs attention.
    expect(await screen.findByText('يحتاج انتباهك', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText(/مجموعات بلا فيديو/)).toBeInTheDocument()
    expect(screen.getByText(/طلاب من غير رسوم مسجلة/)).toBeInTheDocument()
    expect(screen.getByText(/امتحانات لم تُسجَّل درجاتها/)).toBeInTheDocument()
    expect(screen.getByText(/سارة أحمد/)).toBeInTheDocument()
  })
})
