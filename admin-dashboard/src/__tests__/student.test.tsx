/**
 * Student & parent experience tests (Phase 12, Vitest + React Testing
 * Library, jsdom). The backend is mocked at the fetch level with real API
 * shapes — these tests prove the student home renders the student's own
 * groups, attendance + streak, results and lessons, that the parent home
 * shows only linked children, that nav/landing are gated by role, and
 * that the video player uses a signed watch URL with the student's name
 * as a watermark. The real backend is exercised by the smoke check in
 * docs/PHASE12_STUDENT_PARENT_EXPERIENCE.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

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

const MY_GROUPS = {
  items: [
    {
      id: 'g1',
      organization_id: ORG_ID,
      teacher_user_id: 'user-2',
      name: 'مجموعة أ',
      grade_level: 'prep2',
      schedule_note: 'السبت 10ص',
      student_count: 12,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
}

const MY_ATTENDANCE = {
  items: [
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
    {
      id: 'a2',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      student_id: 's1',
      student_name: 'أحمد محمد',
      session_date: '2026-12-07',
      status: 'present',
      recorded_by: 'user-2',
      created_at: '2026-12-07T10:00:00Z',
      updated_at: '2026-12-07T10:00:00Z',
    },
    {
      id: 'a3',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      student_id: 's1',
      student_name: 'أحمد محمد',
      session_date: '2026-12-06',
      status: 'absent',
      recorded_by: 'user-2',
      created_at: '2026-12-06T10:00:00Z',
      updated_at: '2026-12-06T10:00:00Z',
    },
  ],
  total: 3,
  page: 1,
  per_page: 100,
}

const MY_ATTENDANCE_SUMMARY = {
  items: [
    {
      student_id: 's1',
      student_name: 'أحمد محمد',
      present: 2,
      absent: 1,
      late: 0,
      total: 3,
      rate: 0.6667,
    },
  ],
  total: 1,
  page: 1,
  per_page: 1,
}

const MY_RESULTS = {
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
}

const MY_GRADE_SUMMARY = {
  items: [
    {
      student_id: 's1',
      student_name: 'أحمد محمد',
      exams_taken: 1,
      total_marks: 10,
      total_obtained: 8.5,
      average_percentage: 85,
    },
  ],
  total: 1,
  page: 1,
  per_page: 1,
}

// Phase 21B: the parent home now reads the full history from the
// student file (GET /teacher/students/{id}/file) — same numbers as
// the summary fixtures above (attendance 2/3, average 85%).
const MY_FILE = {
  student: MY_STUDENT,
  groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep2' }],
  attendance: {
    present: 2,
    absent: 1,
    late: 0,
    total: 3,
    rate_pct: 66.7,
    recent: [
      { session_date: '2026-12-08', status: 'present', group_name: 'مجموعة أ' },
      { session_date: '2026-12-07', status: 'present', group_name: 'مجموعة أ' },
      { session_date: '2026-12-06', status: 'absent', group_name: 'مجموعة أ' },
    ],
  },
  exams: [
    {
      exam_id: 'e1',
      title: 'امتحان الوحدة 1',
      total_marks: 10,
      exam_date: '2026-12-07',
      marks: 8.5,
    },
  ],
  fees: [],
  homework: [],
  notes: [],
}

const MY_LESSONS = {
  items: [
    {
      id: 'm1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'شرح الوحدة الأولى',
      mime_type: 'video/mp4',
      file_size_bytes: 10485760,
      duration_seconds: 600,
      created_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const MY_LESSONS_2 = {
  items: [
    MY_LESSONS.items[0],
    {
      id: 'm2',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'شرح الوحدة الثانية',
      mime_type: 'video/mp4',
      file_size_bytes: 8388608,
      duration_seconds: 480,
      created_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 20,
}

const WATCH_URL = {
  watch_url: '/api/v1/stream/eyJ0ZXN0IjoidG9rZW4ifQ.sig',
  expires_in_seconds: 900,
  mime_type: 'video/mp4',
  title: 'شرح الوحدة الأولى',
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
  me: typeof ME_STUDENT | typeof ME_PARENT,
  opts: { linked?: boolean; children?: typeof MY_STUDENT[]; lessons?: typeof MY_LESSONS } = {},
) {
  const linked = opts.linked ?? true
  const children = opts.children ?? [MY_STUDENT]
  const lessons = opts.lessons ?? MY_LESSONS
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(me) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/me/student')) {
      if (!linked) {
        return jsonResponse(
          { error: { code: 'not_found', message: 'student record not linked' } },
          404,
        )
      }
      return jsonResponse(MY_STUDENT)
    }
    if (url.includes('/me/children')) return jsonResponse(children)
    if (url.includes('/teacher/students/') && url.includes('/file')) return jsonResponse(MY_FILE)
    if (url.includes('/learning-materials/') && url.includes('/watch')) {
      return jsonResponse(WATCH_URL)
    }
    if (url.includes('/learning-materials/')) return jsonResponse(MY_LESSONS.items[0])
    if (url.includes('/learning-materials')) return jsonResponse(lessons)
    if (url.includes('/attendance/summary')) return jsonResponse(MY_ATTENDANCE_SUMMARY)
    if (url.includes('/attendance')) return jsonResponse(MY_ATTENDANCE)
    if (url.includes('/exams/summary')) return jsonResponse(MY_GRADE_SUMMARY)
    if (url.includes('/results')) return jsonResponse(MY_RESULTS)
    if (url.includes('/groups')) return jsonResponse(MY_GROUPS)
    // Phase 13: the student home now shows my own fees + payment
    // history, and the layout bell asks for the unread count.
    if (url.includes('/finance/collection-history')) {
      return jsonResponse({ items: [], total: 0, total_collected: 0, page: 1, per_page: 10 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/notifications')) {
      return jsonResponse({ unread_count: 0, items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock }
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

describe('student home', () => {
  it('renders my groups, attendance rate, streak, results and lessons', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')

    // Hero greeting uses the student's first name. First test in the
    // file pays the lazy-route cold load, so allow more than the
    // default find timeout (same exact text).
    expect(
      await screen.findByText(/أهلاً يا \u2068أحمد\u2069/, {}, { timeout: 8000 }),
    ).toBeInTheDocument()
    // Streak: 2026-12-08 + 2026-12-07 present, 2026-12-06 absent → 2 days.
    // Stat count-up animation: wait for the exact final value.
    expect(await screen.findByText('2')).toBeInTheDocument()
    expect(screen.getByText('أيام متتالية')).toBeInTheDocument()
    // Attendance rate 67% (ring) and grade average 85% (ring + badge).
    // formatPercent (Intl) wraps the % in bidi marks — match loosely.
    expect(screen.getAllByText(/67\u200e?%\u200e?/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/85\u200e?%\u200e?/).length).toBeGreaterThan(0)
    // My group and its lesson.
    expect(screen.getAllByText('مجموعة أ').length).toBeGreaterThan(0)
    expect(screen.getByText('شرح الوحدة الأولى')).toBeInTheDocument()
    // Latest result: 8.5 / 10 · 85%.
    expect(screen.getByText(/8.5 \/ 10/)).toBeInTheDocument()
    // Lesson links to the protected player.
    expect(screen.getByRole('link', { name: /شاهد الدرس/ })).toHaveAttribute(
      'href',
      '/watch/m1',
    )
    // Redesign: the real average (85%) earns the "متفوق" badge; the
    // streak (2 days) and attendance (67%) earn nothing yet.
    expect(screen.getByText('متفوق')).toBeInTheDocument()
    expect(screen.queryByText('سلسلة نارية')).toBeNull()
    // Redesign: the lesson card shows the real duration (10:00).
    expect(screen.getByText('10:00')).toBeInTheDocument()
  })

  it('shows the not-linked empty state when the student has no linked record', async () => {
    installFetch(ME_STUDENT, { linked: false })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    expect(await screen.findByText(
        'حسابك غير مرتبط بملف طالب بعد. اطلب من المدرس ربط حسابك بملفك، وستظهر هنا مجموعاتك وحضورك ودرجاتك ودروسك.',
      )).toBeInTheDocument()
  })

  it('plays a lesson through the signed watch URL with the name watermark', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)
    await user.click(screen.getByRole('link', { name: /شاهد الدرس/ }))
    const video = await screen.findByTestId('lesson-video')
    // The <video> src is the signed stream URL resolved against the API.
    expect(video).toHaveAttribute(
      'src',
      expect.stringContaining('/api/v1/stream/eyJ0ZXN0IjoidG9rZW4ifQ.sig'),
    )
    expect(video).toHaveAttribute('controlsList', 'nodownload')
    // Watermark carries the student's own name (two overlays on the
    // player; the header shows the name a third time).
    const player = screen.getByTestId('lesson-player')
    expect(within(player).getAllByText(/أحمد محمد/)).toHaveLength(2)
    // Redesign: a single lesson means no "next lesson" step.
    expect(screen.queryByRole('link', { name: /الدرس التالي/ })).toBeNull()
  })

  it('offers the next lesson from the real materials list', async () => {
    installFetch(ME_STUDENT, { lessons: MY_LESSONS_2 })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)
    await user.click(screen.getByRole('link', { name: /شاهد الدرس: \u2068شرح الوحدة الأولى\u2069/ }))
    const next = await screen.findByRole('link', { name: /الدرس التالي/ })
    expect(next).toHaveAttribute('href', '/watch/m2')
    expect(next).toHaveTextContent('شرح الوحدة الثانية')
  })
})

describe('parent home', () => {
  it('shows only the linked child with attendance and grade average', async () => {
    installFetch(ME_PARENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'parent@example.com')
    expect(await screen.findByRole('heading', { name: 'أولادي' })).toBeInTheDocument()
    expect(screen.getByText('أحمد محمد')).toBeInTheDocument()
    // Phase D hierarchy: attendance/grades are labelled bars with
    // the percent beside the label (numbers once, not chips).
    expect(screen.getByText('الحضور')).toBeInTheDocument()
    expect(screen.getAllByText(/67\u200e?%\u200e?/).length).toBeGreaterThan(0)
    expect(screen.getByText('الدرجات')).toBeInTheDocument()
    expect(screen.getAllByText(/85\u200e?%\u200e?/).length).toBeGreaterThan(0)
    // Expand the child card to see recent results and attendance.
    await user.click(screen.getByRole('button', { name: /أحمد محمد/ }))
    expect(screen.getByText(/8.5 \/ 10/)).toBeInTheDocument()
    expect(screen.getByText(/08.?\/12.?\/2026 · مجموعة أ/)).toBeInTheDocument()
  })

  it('shows the empty state when no children are linked yet', async () => {
    installFetch(ME_PARENT, { children: [] })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'parent@example.com')
    expect(await screen.findByText(
        'لا يوجد أولاد مرتبطون بحسابك بعد. اطلب من المدرس ربط حسابك بملف ابنك أو ابنتك، وستظهر متابعته هنا.',
      )).toBeInTheDocument()
  })
})

describe('student/parent navigation', () => {
  it('shows only the home item and Reports for a STUDENT', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('نظرة عامة')).toBeInTheDocument()
    expect(within(nav).getByText('دروسي')).toBeInTheDocument()
    expect(within(nav).getByText('امتحاناتي')).toBeInTheDocument()
    expect(within(nav).getByText('رسومي')).toBeInTheDocument()
    // Phase 13: students see their own report, but nothing else.
    expect(within(nav).getByText('التقارير')).toBeInTheDocument()
    expect(within(nav).queryByText('الطلاب')).toBeNull()
    expect(within(nav).queryByText('المجموعات')).toBeNull()
    expect(within(nav).queryByText('الحضور')).toBeNull()
    expect(within(nav).queryByText('الامتحانات والدرجات')).toBeNull()
    expect(within(nav).queryByText('المالية')).toBeNull()
    expect(within(nav).queryByText('المنظمات')).toBeNull()
  })

  it('shows only the home item and Reports for a PARENT', async () => {
    installFetch(ME_PARENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'parent@example.com')
    await screen.findByRole('heading', { name: 'أولادي' })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('أولادي')).toBeInTheDocument()
    // Phase 13: parents see their children's report, but nothing else.
    expect(within(nav).getByText('التقارير')).toBeInTheDocument()
    expect(within(nav).queryByText('الطلاب')).toBeNull()
    expect(within(nav).queryByText('المالية')).toBeNull()
    expect(within(nav).queryByText('المنظمات')).toBeNull()
  })
})

describe('student/parent landing', () => {
  it('lands a STUDENT on their own page, not the admin dashboard', async () => {
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    expect(await screen.findByText(/أهلاً يا \u2068أحمد\u2069/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'لوحة التحكم' })).toBeNull()
  })
})
