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
      mark: null,
      marked_by: null,
      marked_at: null,
      state: 'submitted_pending',
      files: [
        {
          id: 'f1',
          mime_type: 'image/jpeg',
          original_name: 'page1.jpg',
          size_bytes: 2048,
          created_at: '2026-12-08T10:00:00Z',
        },
      ],
      file_available: true,
      file_mime_type: 'image/jpeg',
      file_original_name: 'page1.jpg',
      file_size_bytes: 2048,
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
    if (url.includes('/homework/') && url.includes('/roster')) {
      return jsonResponse({
        homework_id: 'hw1',
        group_id: 'g1',
        group_name: 'مجموعة أ',
        counts: { submitted_pending: 1, pass: 0, fail: 0, missing: 1, total: 2 },
        students: [
          {
            student_id: 's1',
            student_name: 'أحمد علي',
            student_code: null,
            parent_phone: '01022222222',
            state: 'submitted_pending',
            submission: SUBMISSIONS_PAGE.items[0],
          },
          {
            student_id: 's2',
            student_name: 'سارة علي',
            student_code: null,
            parent_phone: '01033333333',
            state: 'missing',
            submission: null,
          },
        ],
      })
    }
    if (url.includes('/notify-parent')) {
      return jsonResponse({
        student_id: 's2',
        state: 'missing',
        message: 'نتيجة واجب اكتب 10 جمل — لم يسلّم الواجب',
        in_app_recipients: 1,
        whatsapp_url: 'https://wa.me/201033333333?text=x',
        parent_phone_present: true,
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
        return jsonResponse({
          ...SUBMISSIONS_PAGE.items[0],
          status: 'graded',
          mark: 'pass',
          state: 'pass',
        })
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
  await user.type(await screen.findByPlaceholderText('01012345678'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('homework page (teacher)', () => {
  it('lists homework, creates one, and grades a submission', { timeout: 30000 }, async () => {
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
    await waitFor(
      () =>
        expect(screen.getByRole('heading', { name: 'الواجبات' })).toBeInTheDocument(),
      { timeout: 15000 },
    )

    // List renders the homework with its group and due date.
    await waitFor(() => expect(screen.getByText('اكتب 10 جمل')).toBeInTheDocument())
    expect(screen.getByText(/مجموعة أ · الدرجة النهائية 10/)).toBeInTheDocument()

    // Create: open the form, fill it, submit → POST /homework.
    await user.click(screen.getByRole('button', { name: /إضافة واجب/ }))
    await user.type(screen.getByLabelText('عنوان الواجب'), 'واجب جديد')
    const groupSelects = screen.getAllByLabelText('المجموعة')
    await user.selectOptions(groupSelects[0], 'g1')
    await user.click(screen.getByRole('button', { name: /حفظ الواجب/ }))
    await waitFor(() =>
      expect(calls.some((c) => c.startsWith('POST') && c.includes('/homework?'))).toBe(true),
    )

    // Roster dialog: whole group with states + counts; expand a
    // student folder to see the answer and files; mark pass/fail
    // (exactly two states); notify-parent beside the missing one.
    await user.click(screen.getByRole('button', { name: /التسليمات والتصحيح/ }))
    await waitFor(() => expect(screen.getByText(/سارة علي/)).toBeInTheDocument())
    expect(screen.getByText(/لم يسلّموا \u20681\u2069/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /أحمد علي/ }))
    await waitFor(() => expect(screen.getByText('إجابتي هنا.')).toBeInTheDocument())
    expect(screen.getByText('page1.jpg')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'ناجح ويعدي' })[0])
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes('/homework/hw1/submissions/s1/mark'),
        ),
      ).toBe(true),
    )
    // Missing student: «بلّغ ولي الأمر» posts notify-parent.
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    await user.click(screen.getByRole('button', { name: 'بلّغ ولي الأمر' }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes('/homework/hw1/submissions/s2/notify-parent'),
        ),
      ).toBe(true),
    )
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://wa.me/'),
      '_blank',
      'noopener',
    )
    openSpy.mockRestore()
  })
})

describe('homework page (student)', () => {
  it('shows my submission status and submits an answer', { timeout: 30000 }, async () => {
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
    await waitFor(
      () =>
        expect(screen.getByRole('heading', { name: 'الواجبات' })).toBeInTheDocument(),
      { timeout: 15000 },
    )

    await waitFor(() => expect(screen.getByText('اكتب 10 جمل')).toBeInTheDocument())
    expect(screen.getByText('تم التسليم — بانتظار التصحيح')).toBeInTheDocument()
    // Gap wave: camera capture + gallery/PDF multi-upload fields,
    // and the already-submitted photo is listed.
    expect(screen.getByText('التقط صورة للواجب')).toBeInTheDocument()
    expect(screen.getByText('اختر صورًا أو ملف PDF من هاتفك')).toBeInTheDocument()
    const fileInputs = document.querySelectorAll('input[type="file"]')
    expect(
      Array.from(fileInputs).some(
        (i) => i.getAttribute('capture') === 'environment',
      ),
    ).toBe(true)
    expect(screen.getByText('page1.jpg')).toBeInTheDocument()

    // Untouched re-submit: the box already shows the saved answer,
    // so tapping إعادة التسليم without editing must send it (not
    // error «اكتب إجابتك أولاً»).
    const box = screen.getByLabelText('إجابتك')
    expect(box).toHaveValue('إجابتي هنا.')
    await user.click(screen.getByRole('button', { name: /إعادة التسليم/ }))
    await waitFor(() =>
      expect(
        calls.filter(
          (c) => c.startsWith('POST') && c.includes('/homework/hw1/submissions'),
        ),
      ).toHaveLength(1),
    )
    // Re-submit with an edit replaces the answer while ungraded.
    await user.clear(box)
    await user.type(box, 'إجابة جديدة')
    await user.click(screen.getByRole('button', { name: /إعادة التسليم/ }))
    await waitFor(() =>
      expect(
        calls.filter(
          (c) => c.startsWith('POST') && c.includes('/homework/hw1/submissions'),
        ),
      ).toHaveLength(2),
    )
    await waitFor(() =>
      expect(screen.getAllByText('تم تسليم الواجب').length).toBeGreaterThan(0),
    )
  })
})

describe('lessons page (teacher)', () => {
  it('lists materials, uploads a video, and deletes one', { timeout: 30000 }, async () => {
    // Video upload is behind VITE_VIDEO_UPLOAD_ENABLED (default off);
    // this test proves the kept upload code still works when enabled.
    vi.stubEnv('VITE_VIDEO_UPLOAD_ENABLED', 'true')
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

    // Delete asks for confirmation (ConfirmDialog), then calls DELETE.
    await user.click(screen.getByRole('button', { name: /حذف/ }))
    await user.click(await screen.findByRole('button', { name: 'تأكيد' }))
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('DELETE') && c.includes('/learning-materials/m1')),
      ).toBe(true),
    )
  })

  it('links from the teacher home to homework and lessons', { timeout: 30000 }, async () => {
    window.history.pushState({}, '', '/')
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /فتح صفحة الواجبات/ })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /ضيف درسًا أو اعرض الدروس/ })).toBeInTheDocument()
    // The sidebar offers both pages too.
    const nav = screen.getByLabelText('القائمة الرئيسية')
    expect(within(nav).getByText('الواجبات')).toBeInTheDocument()
    expect(within(nav).getByText('الدروس')).toBeInTheDocument()
  })
})
