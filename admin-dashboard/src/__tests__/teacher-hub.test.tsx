/**
 * Teacher Hub tests (Phase 18, Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level with real API shapes — these
 * tests prove the TeacherHome renders the hub payload: business money
 * math, today's sessions in time order, alerts, follow-up, pending
 * homework and the week summary; that an assistant never sees money;
 * and that clicking a student opens the full student file (with notes
 * and the invite link). The real backend is exercised by
 * backend/tests/test_teacher_hub.py.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_TEACHER = {
  id: 'user-2',
  email: 'teacher@example.com',
  full_name: 'معلم',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'TEACHER' }],
}

const ME_ASSISTANT = {
  id: 'user-3',
  email: 'assistant@example.com',
  full_name: 'مساعد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ASSISTANT' }],
}

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

const HUB = {
  business: {
    expected_piasters: 145000,
    collected_piasters: 90000,
    remaining_piasters: 55000,
    paid_students: 8,
    unpaid_students: 4,
    per_group: [
      {
        group_id: 'g1',
        name: 'مجموعة أ',
        expected_piasters: 100000,
        collected_piasters: 70000,
        remaining_piasters: 30000,
        paid_students: 6,
        unpaid_students: 2,
      },
      {
        group_id: 'g2',
        name: 'مجموعة ب',
        expected_piasters: 45000,
        collected_piasters: 20000,
        remaining_piasters: 25000,
        paid_students: 2,
        unpaid_students: 2,
      },
    ],
    top_unpaid: [
      {
        student_id: 's9',
        full_name: 'أحمد علي',
        code: '1101',
        balance_piasters: 28000,
        due_date: '2026-12-01',
        days_overdue: 9,
      },
    ],
  },
  today_sessions: [
    {
      group_id: 'g2',
      name: 'مجموعة ب',
      grade_level: 'prep2',
      start_time: '09:00',
      end_time: '10:00',
      student_count: 8,
      recorded: false,
    },
    {
      group_id: 'g1',
      name: 'مجموعة أ',
      grade_level: 'prep1',
      start_time: '16:00',
      end_time: '17:00',
      student_count: 12,
      recorded: true,
    },
  ],
  unscheduled_groups: [
    {
      group_id: 'g3',
      name: 'مجموعة ج',
      grade_level: 'prep3',
      start_time: null,
      end_time: null,
      student_count: 5,
      recorded: false,
    },
  ],
  alerts: {
    late_payers: [
      {
        student_id: 's9',
        full_name: 'أحمد علي',
        code: '1101',
        balance_piasters: 28000,
        due_date: '2026-12-01',
        days_overdue: 9,
      },
    ],
    many_absences: [
      {
        student_id: 's10',
        full_name: 'سارة محمد',
        code: '1102',
        absences_30d: 4,
      },
    ],
  },
  needs_follow_up: [
    {
      student_id: 's10',
      full_name: 'سارة محمد',
      code: '1102',
      group_name: 'مجموعة أ',
      reason: 'absences_3_consecutive',
      detail: '3 غياب متتالي',
    },
  ],
  pending_homework: {
    count: 2,
    items: [
      {
        homework_id: 'h1',
        title: 'واجب الوحدة 2',
        group_name: 'مجموعة أ',
        due_date: '2026-12-09',
        ungraded_count: 2,
      },
    ],
  },
  week_summary: {
    week_start: '2026-12-05',
    week_end: '2026-12-11',
    sessions: 6,
    attendance_rate_pct: 87.5,
    collected_piasters: 42000,
  },
  assistants: [
    {
      user_id: 'u9',
      email: 'asst@example.com',
      full_name: 'مساعد أول',
      assistant_job: 'attendance',
    },
  ],
}

const HUB_ASSISTANT = {
  ...HUB,
  business: null,
  alerts: { late_payers: [], many_absences: HUB.alerts.many_absences },
  week_summary: { ...HUB.week_summary, collected_piasters: null },
  assistants: [],
}

const EXAMS_PAGE = {
  items: [
    {
      id: 'e1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'امتحان الوحدة الأولى',
      total_marks: 10,
      exam_date: '2026-12-07',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 5,
}

const STUDENT_FILE = {
  student: {
    id: 's9',
    organization_id: ORG_ID,
    branch_id: 'b1',
    full_name: 'أحمد علي',
    phone: '01111111111',
    parent_phone: '01022222222',
    parent_whatsapp_opted_in: true,
    grade_level: 'prep1',
    notes: null,
    code: '1101',
    created_at: '2026-12-08T10:00:00Z',
    updated_at: '2026-12-08T10:00:00Z',
  },
  groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep1' }],
  attendance: {
    present: 5,
    absent: 1,
    late: 0,
    total: 6,
    rate_pct: 83.3,
    recent: [
      { session_date: '2026-12-09', status: 'present', group_name: 'مجموعة أ' },
    ],
  },
  exams: [
    {
      exam_id: 'e1',
      title: 'امتحان الوحدة الأولى',
      total_marks: 10,
      exam_date: '2026-12-07',
      marks: 9,
    },
  ],
  fees: [
    {
      id: 'f1',
      organization_id: ORG_ID,
      student_id: 's9',
      student_name: 'أحمد علي',
      amount: 15000,
      currency: 'EGP',
      due_date: '2026-12-01',
      description: 'رسوم ديسمبر',
      status: 'unpaid',
      paid: 0,
      balance: 15000,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(
  me: typeof ME_TEACHER | typeof ME_ASSISTANT | typeof ME_OWNER,
  hub: typeof HUB | typeof HUB_ASSISTANT = HUB,
) {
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
    if (url.includes('/members')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    // The student file must be checked before the generic /students match.
    if (url.includes('/teacher/students/') && url.includes('/file')) {
      return jsonResponse(STUDENT_FILE)
    }
    if (url.includes('/teacher/students/') && url.includes('/notes') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      return jsonResponse(
        {
          id: 'n1',
          organization_id: ORG_ID,
          student_id: 's9',
          teacher_user_id: 'user-2',
          teacher_name: 'معلم',
          note: body.note,
          created_at: '2026-12-10T10:00:00Z',
          updated_at: '2026-12-10T10:00:00Z',
        },
        201,
      )
    }
    if (url.includes('/teacher/invites') && init?.method === 'POST') {
      return jsonResponse(
        {
          id: 'inv1',
          organization_id: ORG_ID,
          student_id: 's9',
          group_id: 'g1',
          group_name: 'مجموعة أ',
          token: 'tok-abc123',
          url: '/invite/tok-abc123',
          expires_at: '2027-01-09T00:00:00Z',
          used_at: null,
          revoked_at: null,
          created_at: '2026-12-10T10:00:00Z',
        },
        201,
      )
    }
    if (url.includes('/teacher/hub')) return jsonResponse(hub)
    if (url.includes('/exams')) return jsonResponse(EXAMS_PAGE)
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/groups')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 100 })
    }
    if (url.includes('/attendance')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 1 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string, passwordLabel = 'كلمة المرور', loginLabel = /دخول/) {
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
  await user.type(screen.getByLabelText(passwordLabel), 'secret123')
  await user.click(screen.getByRole('button', { name: loginLabel }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.dir = 'rtl'
  document.documentElement.lang = 'ar'
})

describe('teacher hub (RTL, Arabic)', () => {
  it('renders business money, sessions in time order, alerts, follow-up, homework and week summary', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    expect(
      await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')

    // Business overview: expected 1450, collected 900, remaining 550 EGP.
    // Exact rendered format (formatMoney ar): '1,450 ج.م' — findBy
    // because the h1 also renders in the loading state.
    expect(await screen.findByText('1,450 ج.م', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('900 ج.م')).toBeInTheDocument()
    expect(screen.getByText('550 ج.م')).toBeInTheDocument()
    // Top unpaid student with code badge (also listed under late payers).
    expect(screen.getAllByText('#1101')).toHaveLength(2)
    // Stats: 3 groups, 25 students, 1 of 3 sessions recorded today.
    // Stat values count up (AnimatedValue, 700ms) — wait for exact finals.
    expect(await screen.findByText('25', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('1 / 3', {}, { timeout: 5000 })).toBeInTheDocument()
    // Sessions render in time order: 09:00 before 16:00.
    const html = document.body.innerHTML
    expect(html.indexOf('09:00')).toBeLessThan(html.indexOf('16:00'))
    // Unscheduled group section (name also listed under My groups).
    expect(screen.getByText('مجموعات من غير حصة النهارده')).toBeInTheDocument()
    expect(screen.getByText('مجموعة ج')).toBeInTheDocument()
    // Alerts + follow-up (سارة محمد appears in both lists).
    expect(screen.getByText('طلاب متأخرون في الدفع')).toBeInTheDocument()
    expect(screen.getAllByText('سارة محمد')).toHaveLength(2)
    expect(screen.getByText('يحتاج متابعة')).toBeInTheDocument()
    // Pending homework: 2 ungraded submissions of 'واجب الوحدة 2'.
    expect(screen.getByText('واجب الوحدة 2')).toBeInTheDocument()
    expect(screen.getByText(/\u20682\u2069 تسليم/)).toBeInTheDocument()
    // Week summary: 6 sessions, 87.5% attendance, 420 EGP collected.
    expect(screen.getByText('ملخص الأسبوع')).toBeInTheDocument()
    // Unified formatPercent renders whole percents (87.5 -> 88)
    // with bidi marks around the % sign.
    expect(screen.getByText('88\u200e%\u200e')).toBeInTheDocument()
    expect(screen.getByText('420 ج.م')).toBeInTheDocument()
    // Record-attendance links exist for the unrecorded groups, and
    // the morning group's link points at its group.
    const recordLinks = screen.getAllByRole('link', { name: /تسجيل الحضور/ })
    expect(recordLinks.map((l) => l.getAttribute('href'))).toContain(
      '/attendance?group_id=g2',
    )
    // Latest exams kept from the old page.
    expect(screen.getByText('امتحان الوحدة الأولى')).toBeInTheDocument()
  })

  it('opens the full student file when a student name is clicked, and adds a note', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })

    // The top-unpaid row is a button with the student name (the same
    // student also appears under late payers — take the first).
    await user.click(screen.getAllByRole('button', { name: /أحمد علي/ })[0])
    // Student file dialog chunk loads lazily on first open.
    const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(dialog).getByText('#1101')).toBeInTheDocument()
    // Attendance summary + exam + fee from the file payload.
    expect(within(dialog).getByText(/الحضور والغياب/)).toBeInTheDocument()
    expect(within(dialog).getByText('امتحان الوحدة الأولى')).toBeInTheDocument()
    expect(within(dialog).getByText(/رسوم ديسمبر/)).toBeInTheDocument()
    // Parent WhatsApp button points at the parent number.
    expect(
      within(dialog).getByRole('link', { name: /مراسلة ولي الأمر على واتساب/ }),
    ).toHaveAttribute('href', 'https://wa.me/201022222222')
    // Invite: pick the group and create the link.
    await user.click(within(dialog).getByRole('button', { name: /إنشاء رابط دعوة/ }))
    await waitFor(() =>
      expect(
        within(dialog).getByDisplayValue('http://localhost:3000/invite/tok-abc123'),
      ).toBeInTheDocument(),
    )
    // Add a teacher note.
    await user.type(
      within(dialog).getByPlaceholderText('اكتب ملاحظة عن الطالب…'),
      'يحتاج مراجعة الوحدة الثانية',
    )
    await user.click(within(dialog).getByRole('button', { name: /إضافة ملاحظة/ }))
    await waitFor(() =>
      expect(screen.getByText('تمت إضافة الملاحظة')).toBeInTheDocument(),
    )
  })
})

describe('assistant hub', () => {
  it('hides every money section when business is null', async () => {
    installFetch(ME_ASSISTANT, HUB_ASSISTANT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'assistant@example.com')

    await screen.findByRole('heading', { name: 'المجموعات' })
    // No business overview, no week money, no late-payer names.
    expect(screen.queryByText('ملخص الرسوم والمدفوعات')).toBeNull()
    expect(screen.queryByText('المُحصَّل هذا الأسبوع')).toBeNull()
    expect(screen.queryByText('1,450 ج.م')).toBeNull()
    expect(screen.queryByText('أحمد علي')).toBeNull()
    // Non-money sections still render: sessions, absences, follow-up.
    expect(screen.getByText('مجموعة أ')).toBeInTheDocument()
    expect(screen.getByText('الأكثر غيابًا')).toBeInTheDocument()
    expect(screen.getByText('ملخص الأسبوع')).toBeInTheDocument()
    // Unified formatPercent renders whole percents (87.5 -> 88)
    // with bidi marks around the % sign.
    expect(screen.getByText('88\u200e%\u200e')).toBeInTheDocument()
  })
})

describe('teacher hub (LTR, English)', () => {
  it('renders the hub in English with LTR direction', async () => {
    localStorage.setItem('be-brand-lang', 'en')
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com', 'Password', /sign in/i)

    expect(
      await screen.findByRole('heading', { name: 'My groups', level: 1 }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('ltr')
    expect(await screen.findByText('Fees and payments overview', {}, { timeout: 5000 })).toBeInTheDocument()
    // 'Expected' labels both the org total and the per-group column.
    expect(screen.getAllByText('Expected')).toHaveLength(2)
    // Money formats in English: EGP 1,450.
    expect(await screen.findByText('EGP 1,450', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText("Today's sessions")).toBeInTheDocument()
    expect(screen.getByText('Needs follow-up')).toBeInTheDocument()
    expect(screen.getByText('Week summary')).toBeInTheDocument()
    // Teachers do not manage assistants (OWNER/ADMIN only).
    expect(screen.queryByText('Assistants')).toBeNull()
  })
})
