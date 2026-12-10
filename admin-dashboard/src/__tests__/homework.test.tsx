/**
 * Homework + lessons tests (Phase 17 Step 7, D-06 — Vitest + React
 * Testing Library, jsdom). The backend is mocked at the fetch level
 * with real API shapes — these tests prove the homework page renders
 * the list, creates homework, opens submissions and grades them, that
 * a student can submit an answer, and that the lessons page lists
 * materials, uploads a video (FormData) and deletes one. The real
 * backend is exercised by backend/tests/test_homework.py.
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

const ME_STUDENT = {
  id: 'user-9',
  email: 'student@example.com',
  full_name: 'طالب',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'STUDENT' }],
}

const GROUPS_PAGE = {
  items: [
    {
      id: 'g1',
      organization_id: ORG_ID,
      branch_id: 'b1',
      teacher_user_id: 'user-2',
      name: 'مجموعة أ',
      grade_level: 'prep1',
      schedule_note: null,
      student_count: 2,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
}

const HOMEWORK_PAGE = {
  items: [
    {
      id: 'hw1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'اكتب 10 جمل',
      description: 'استخدم المضارع البسيط.',
      due_date: '2026-12-20',
      total_marks: 10,
      created_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const SUBMISSIONS_PAGE = {
  items: [
    {
      id: 'sub1',
      organization_id: ORG_ID,
      homework_id: 'hw1',
      student_id: 's1',
      student_name: 'أحمد علي',
      status: 'submitted',
      content: 'إجابتي هنا.',
      grade: null,
      feedback: null,
      graded_by: null,
      graded_at: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
}

const ENROLLMENTS = [
  {
    group_id: 'g1',
    student_id: 's1',
    full_name: 'أحمد علي',
    grade_level: 'prep1',
    enrolled_at: '2026-12-08T10:00:00Z',
  },
  {
    group_id: 'g1',
    student_id: 's2',
    full_name: 'سارة علي',
    grade_level: 'prep2',
    enrolled_at: '2026-12-08T10:00:00Z',
  },
]

const MATERIALS_PAGE = {
  items: [
    {
      id: 'm1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'درس الوحدة الأولى',
      mime_type: 'video/mp4',
      file_size_bytes: 12582912,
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

function installFetch(me: typeof ME_TEACHER | typeof ME_STUDENT) {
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
    // Phase 18: the teacher home is one GET /teacher/hub call now.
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
        today_sessions: [
          {
            group_id: 'g1',
            name: 'مجموعة أ',
            grade_level: 'prep1',
            start_time: '16:00',
            end_time: '17:00',
            student_count: 2,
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
      })
    }
    if (url.includes('/homework/') && url.includes('/submissions')) {
      if ((init?.method ?? 'GET') === 'POST') {
        return jsonResponse(
          { ...SUBMISSIONS_PAGE.items[0], content: 'إجابة جديدة' },
          201,
        )
      }
      if (init?.method === 'PATCH') {
        return jsonResponse({ ...SUBMISSIONS_PAGE.items[0], status: 'graded', grade: 8.5 })
      }
      return jsonResponse(SUBMISSIONS_PAGE)
    }
    if (url.includes('/homework')) {
      if ((init?.method ?? 'GET') === 'POST') {
        return jsonResponse(HOMEWORK_PAGE.items[0], 201)
      }
      return jsonResponse(HOMEWORK_PAGE)
    }
    if (url.includes('/enrollments')) return jsonResponse(ENROLLMENTS)
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    if (url.includes('/learning-materials/upload')) {
      return jsonResponse(MATERIALS_PAGE.items[0], 201)
    }
    if (url.includes('/learning-materials')) {
      return jsonResponse(MATERIALS_PAGE)
    }
    if (url.includes('/exams')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 5 })
    }
    if (url.includes('/attendance')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 1 })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/finance/collection-history')) {
      return jsonResponse({ items: [], total: 0, total_collected: 0, page: 1, per_page: 10 })
    }
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/notifications')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 10 })
    }
    if (url.includes('/me/student')) {
      return jsonResponse(
        {
          id: 's1',
          organization_id: ORG_ID,
          branch_id: 'b1',
          full_name: 'أحمد علي',
          phone: '01011111111',
          parent_phone: '01022222222',
          grade_level: 'prep1',
          notes: null,
          created_at: '2026-12-08T10:00:00Z',
          updated_at: '2026-12-08T10:00:00Z',
        },
        200,
      )
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('name@example.com'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('homework page (teacher)', () => {
  it('lists homework, creates one, and grades a submission', async () => {
    window.history.pushState({}, '', '/')
    const { calls } = installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    // Login lands on the teacher home; open Homework from the sidebar.
    // (The page is lazy-loaded, so wait for its h1 — the teacher home
    // has no 'الواجبات' heading, which also proves the route changed.)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /فتح صفحة الواجبات/ })).toBeInTheDocument(),
    )
    const nav = screen.getByLabelText('القائمة الرئيسية')
    await user.click(within(nav).getByText('الواجبات'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'الواجبات' })).toBeInTheDocument(),
    )

    // List renders the homework with its group and due date.
    await waitFor(() => expect(screen.getByText('اكتب 10 جمل')).toBeInTheDocument())
    expect(screen.getByText(/مجموعة أ · الدرجة الكلية 10/)).toBeInTheDocument()

    // Create: open the form, fill it, submit → POST /homework.
    await user.click(screen.getByRole('button', { name: /إضافة واجب/ }))
    await user.type(screen.getByLabelText('عنوان الواجب'), 'واجب جديد')
    const groupSelects = screen.getAllByLabelText('المجموعة')
    await user.selectOptions(groupSelects[0], 'g1')
    await user.click(screen.getByRole('button', { name: /حفظ الواجب/ }))
    await waitFor(() =>
      expect(calls.some((c) => c.startsWith('POST') && c.includes('/homework?'))).toBe(true),
    )

    // Submissions dialog: the submitted answer + who has not
    // submitted yet; grading posts a PATCH. (Enrollments load a
    // tick after the submissions, so wait for the name.)
    await user.click(screen.getByRole('button', { name: /التسليمات والتصحيح/ }))
    await waitFor(() => expect(screen.getByText('إجابتي هنا.')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText(/سارة علي/)).toBeInTheDocument())
    const gradeInput = screen.getByPlaceholderText('من 10')
    await user.type(gradeInput, '8.5')
    await user.click(screen.getByRole('button', { name: /حفظ الدرجة/ }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.startsWith('PATCH') && c.includes('/homework/hw1/submissions/s1'),
        ),
      ).toBe(true),
    )
  })
})

describe('homework page (student)', () => {
  it('shows my submission status and submits an answer', async () => {
    window.history.pushState({}, '', '/')
    const { calls } = installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')

    // Students land on their home page and have no sidebar link to
    // Homework — navigate by URL (popstate drives the router). The
    // page is lazy-loaded: wait for its h1, not for a homework title
    // (the student home renders the same titles in its own section).
    await waitFor(() => expect(screen.getByText(/أهلاً يا/)).toBeInTheDocument())
    window.history.pushState({}, '', '/homework')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'الواجبات' })).toBeInTheDocument(),
    )

    await waitFor(() => expect(screen.getByText('اكتب 10 جمل')).toBeInTheDocument())
    expect(screen.getByText('تم التسليم — بانتظار التصحيح')).toBeInTheDocument()

    // Re-submit replaces the answer while ungraded.
    const box = screen.getByLabelText('إجابتك')
    await user.clear(box)
    await user.type(box, 'إجابة جديدة')
    await user.click(screen.getByRole('button', { name: /إعادة التسليم/ }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.startsWith('POST') && c.includes('/homework/hw1/submissions'),
        ),
      ).toBe(true),
    )
    await waitFor(() => expect(screen.getByText('تم تسليم الواجب')).toBeInTheDocument())
  })
})

describe('lessons page (teacher)', () => {
  it('lists materials, uploads a video, and deletes one', async () => {
    window.history.pushState({}, '', '/')
    const { calls } = installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /فتح صفحة الواجبات/ })).toBeInTheDocument(),
    )
    const nav = screen.getByLabelText('القائمة الرئيسية')
    await user.click(within(nav).getByText('الدروس'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'الدروس' })).toBeInTheDocument(),
    )

    // List renders the material with a watch link.
    await waitFor(() => expect(screen.getByText('درس الوحدة الأولى')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: /مشاهدة/ })).toHaveAttribute('href', '/watch/m1')

    // Upload: title + group + video file → multipart POST.
    // Exact names: the header toggle is 'رفع درس', the submit button
    // is 'رفع الدرس' — a regex would match both.
    await user.click(screen.getByRole('button', { name: 'رفع درس' }))
    await user.type(screen.getByLabelText('عنوان الدرس'), 'درس جديد')
    const file = new File(['fake-video-bytes'], 'lesson.mp4', { type: 'video/mp4' })
    const input = screen.getByLabelText(/ملف الفيديو/) as HTMLInputElement
    await user.upload(input, file)
    await user.click(screen.getByRole('button', { name: 'رفع الدرس' }))
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('POST') && c.includes('/learning-materials/upload')),
      ).toBe(true),
    )

    // Delete asks for confirmation, then calls DELETE.
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: /حذف/ }))
    expect(confirmSpy).toHaveBeenCalled()
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('DELETE') && c.includes('/learning-materials/m1')),
      ).toBe(true),
    )
    confirmSpy.mockRestore()
  })

  it('links from the teacher home to homework and lessons', async () => {
    window.history.pushState({}, '', '/')
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /فتح صفحة الواجبات/ })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /رفع درس \/ عرض الدروس/ })).toBeInTheDocument()
    // The sidebar offers both pages too.
    const nav = screen.getByLabelText('القائمة الرئيسية')
    expect(within(nav).getByText('الواجبات')).toBeInTheDocument()
    expect(within(nav).getByText('الدروس')).toBeInTheDocument()
  })
})
