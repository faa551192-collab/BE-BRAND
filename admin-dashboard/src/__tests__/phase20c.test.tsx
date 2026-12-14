/**
 * Phase 20C frontend tests (Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level with real API shapes —
 * these tests prove the lessons page creates a YouTube link lesson,
 * the homework page uploads a file submission, and the watch page
 * renders a YouTube embed (with the honest-limit copy) and an
 * upload player. The real backend is exercised by
 * backend/tests/test_phase20c.py.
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
      file_available: false,
      file_mime_type: null,
      file_original_name: null,
      file_size_bytes: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 100,
}

const MATERIALS_PAGE = {
  items: [
    {
      id: 'm1',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'درس الوحدة الأولى',
      source_type: 'upload',
      source_url: null,
      embed_url: null,
      mime_type: 'video/mp4',
      file_size_bytes: 12582912,
      duration_seconds: 600,
      created_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
    {
      id: 'm2',
      organization_id: ORG_ID,
      group_id: 'g1',
      group_name: 'مجموعة أ',
      title: 'درس يوتيوب',
      source_type: 'youtube',
      source_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      embed_url:
        'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1',
      mime_type: null,
      file_size_bytes: null,
      duration_seconds: null,
      created_by: 'user-2',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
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

const WATCH_PROGRESS = {
  material_id: 'm2',
  student_id: 's1',
  student_name: 'أحمد علي',
  duration_seconds: null,
  watched_seconds: 30,
  watch_pct: null,
  segments_count: 2,
  high_speed: false,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(me: typeof ME_TEACHER | typeof ME_STUDENT) {
  const calls: string[] = []
  const bodies: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (typeof init?.body === 'string') bodies.push(init.body)
    if (url.endsWith('/auth/login')) {
      loggedIn = true
      return jsonResponse({ status: 'ok', expires_in: 900 })
    }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? jsonResponse(me)
        : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    }
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse(ORG)
    }
    if (url.includes('/members')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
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
        today_sessions: [],
        unscheduled_groups: [],
        alerts: { late_payers: [], many_absences: [] },
        needs_follow_up: [],
        pending_homework: { count: 0, items: [] },
        week_summary: {
          week_start: '2026-12-05',
          week_end: '2026-12-11',
          sessions: 0,
          attendance_rate_pct: null,
          collected_piasters: 0,
        },
        assistants: [],
      })
    }
    if (url.includes('/watch-progress')) return jsonResponse(WATCH_PROGRESS)
    if (url.includes('/watch-segments')) return jsonResponse(WATCH_PROGRESS)
    if (url.includes('/learning-materials/m2/watch')) {
      return jsonResponse({ error: { code: 'validation_error', message: 'link' } }, 422)
    }
    if (url.includes('/learning-materials/m1/watch')) {
      return jsonResponse({
        watch_url: '/api/v1/stream/token123',
        expires_in_seconds: 900,
        mime_type: 'video/mp4',
        title: 'درس الوحدة الأولى',
      })
    }
    if (url.includes('/learning-materials/link')) {
      return jsonResponse(MATERIALS_PAGE.items[1], 201)
    }
    if (url.includes('/learning-materials/m2')) {
      return jsonResponse(MATERIALS_PAGE.items[1])
    }
    if (url.includes('/learning-materials/m1')) {
      return jsonResponse(MATERIALS_PAGE.items[0])
    }
    if (url.includes('/learning-materials')) {
      if ((init?.method ?? 'GET') === 'POST') {
        return jsonResponse(MATERIALS_PAGE.items[0], 201)
      }
      return jsonResponse(MATERIALS_PAGE)
    }
    if (url.includes('/homework/') && url.includes('/submissions/file')) {
      return jsonResponse(
        { ...SUBMISSIONS_PAGE.items[0], file_available: true, file_mime_type: 'image/png', file_original_name: 'hw.png', file_size_bytes: 1234 },
        201,
      )
    }
    if (url.includes('/homework/') && url.includes('/submissions')) {
      return jsonResponse(SUBMISSIONS_PAGE)
    }
    if (url.includes('/homework')) return jsonResponse(HOMEWORK_PAGE)
    if (url.includes('/groups')) return jsonResponse(GROUPS_PAGE)
    if (url.includes('/me/student')) {
      return jsonResponse({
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
      })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls, bodies }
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
})

describe('phase 20C lessons page (teacher)', () => {
  it('creates a YouTube link lesson and shows its source badge', async () => {
    window.history.pushState({}, '', '/')
    const { calls, bodies } = installFetch(ME_TEACHER)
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

    // The seeded YouTube lesson renders with its source badge.
    await waitFor(() => expect(screen.getByText('درس يوتيوب')).toBeInTheDocument())
    expect(screen.getAllByText('رابط YouTube').length).toBeGreaterThan(0)

    // Create a link lesson: pick YouTube, paste the URL, submit.
    // Upload is flag-gated off by default: the header action is link-only.
    await user.click(screen.getByRole('button', { name: 'إضافة درس' }))
    await user.type(screen.getByLabelText('عنوان الدرس'), 'درس رابط جديد')
    await user.selectOptions(screen.getByLabelText('مصدر الدرس'), 'youtube')
    await user.type(
      screen.getByLabelText('رابط فيديو الدرس'),
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    )
    await user.click(screen.getByRole('button', { name: 'إضافة درس من رابط' }))
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('POST') && c.includes('/learning-materials/link')),
      ).toBe(true),
    )
    expect(bodies.some((b) => b.includes('"source_type":"youtube"'))).toBe(true)
    await waitFor(() => expect(screen.getByText('تمت إضافة الدرس برابط')).toBeInTheDocument())
  })
})

describe('phase 20C homework page (student)', () => {
  it('uploads a photo file for a homework submission', async () => {
    window.history.pushState({}, '', '/')
    const { calls } = installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')

    await waitFor(() => expect(screen.getByText(/أهلاً يا/)).toBeInTheDocument())
    window.history.pushState({}, '', '/homework')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'الواجبات' })).toBeInTheDocument(),
    )
    await waitFor(() => expect(screen.getByText('اكتب 10 جمل')).toBeInTheDocument())

    // Gap wave: gallery UploadField auto-uploads on pick (XHR with
    // progress), posting multipart to /submissions/file — no separate
    // upload button. Stub XHR (fetch mock cannot see XHR requests).
    const xhrCalls: string[] = []
    class FakeXHR {
      upload: { onprogress: ((e: unknown) => void) | null } = { onprogress: null }
      status = 201
      responseText = JSON.stringify({ id: 'sub1', homework_id: 'hw1' })
      withCredentials = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private method = ''
      private url = ''
      open(method: string, url: string) {
        this.method = method
        this.url = url
      }
      setRequestHeader() {}
      send() {
        xhrCalls.push(`${this.method} ${this.url}`)
        this.upload.onprogress?.({ lengthComputable: true, loaded: 10, total: 10 })
        this.onload?.()
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    const file = new File(['fake-png-bytes'], 'hw.png', { type: 'image/png' })
    // The zone is the accessible control; its hidden input is the
    // gallery one (accepts PDF, unlike the camera input).
    expect(
      screen.getByRole('button', { name: 'اختر صورًا أو ملف PDF من هاتفك' }),
    ).toBeInTheDocument()
    const input = document.querySelector(
      'input[type="file"][accept*="application/pdf"]',
    ) as HTMLInputElement
    await user.upload(input, file)
    await waitFor(() =>
      expect(
        xhrCalls.some(
          (c) => c.startsWith('POST') && c.includes('/homework/hw1/submissions/file'),
        ),
      ).toBe(true),
    )
    await waitFor(() => expect(screen.getByText('تم الرفع')).toBeInTheDocument())
    void calls
  })
})

describe('phase 20C watch page (student)', () => {
  it('renders a YouTube embed with honest-limit copy and watch progress', async () => {
    window.history.pushState({}, '', '/')
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')

    await waitFor(() => expect(screen.getByText(/أهلاً يا/)).toBeInTheDocument())
    window.history.pushState({}, '', '/watch/m2')
    window.dispatchEvent(new PopStateEvent('popstate'))

    const embed = await screen.findByTestId('lesson-embed')
    expect(embed).toHaveAttribute(
      'src',
      expect.stringContaining('youtube-nocookie.com/embed/dQw4w9WgXcQ'),
    )
    // Honest limit: the player may open YouTube, and that viewing
    // is not recorded here.
    await waitFor(() =>
      expect(screen.getByText(/لو فتحت الفيديو على YouTube من المشغّل/)).toBeInTheDocument(),
    )
    // Real progress from the API (30 s watched, no % for a link).
    await waitFor(() =>
      expect(screen.getByText('نسبة المشاهدة')).toBeInTheDocument(),
    )
    expect(screen.getByText(/شاهدت \u206830\u2069 ثانية/)).toBeInTheDocument()
  })

  it('renders the protected upload player with a signed watch URL', async () => {
    window.history.pushState({}, '', '/')
    installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')

    await waitFor(() => expect(screen.getByText(/أهلاً يا/)).toBeInTheDocument())
    window.history.pushState({}, '', '/watch/m1')
    window.dispatchEvent(new PopStateEvent('popstate'))

    const video = await screen.findByTestId('lesson-video')
    expect(video).toHaveAttribute('src', expect.stringContaining('/api/v1/stream/token123'))
    await waitFor(() =>
      expect(screen.getByText(/رابط المشاهدة هذا مؤقت ومرتبط بحسابك/)).toBeInTheDocument(),
    )
  })
})
