/**
 * Video-upload feature flag (owner decision): upload UI is OFF by
 * default (VITE_VIDEO_UPLOAD_ENABLED), teachers add YouTube/Drive
 * link lessons only, already-uploaded lessons keep playing, and the
 * upload code stays intact for re-enabling. Backend mocked at the
 * fetch level with real API shapes (same harness as phase20c).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { isVideoUploadEnabled } from '../lib/featureFlags'
import { lessonEmbedUrl, withEnableJsApi } from '../lib/lessonEmbed'
import { STRING_TABLES } from '../lib/i18n-tables'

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

const baseMaterial = {
  organization_id: ORG_ID,
  group_id: 'g1',
  group_name: 'مجموعة أ',
  mime_type: null,
  file_size_bytes: null,
  duration_seconds: null,
  created_by: 'user-2',
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-08T10:00:00Z',
}

// m1: pre-existing upload (must keep playing with the flag off).
// m2/m3: link lessons whose embed_url is null — the player must
// still derive the nocookie / drive-preview embed from the link.
const MATERIALS = [
  {
    ...baseMaterial,
    id: 'm1',
    title: 'درس مرفوع قديم',
    source_type: 'upload',
    source_url: null,
    embed_url: null,
    mime_type: 'video/mp4',
    file_size_bytes: 12582912,
    duration_seconds: 600,
  },
  {
    ...baseMaterial,
    id: 'm2',
    title: 'درس يوتيوب',
    source_type: 'youtube',
    source_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    embed_url: null,
  },
  {
    ...baseMaterial,
    id: 'm3',
    title: 'درس درايف',
    source_type: 'drive',
    source_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing',
    embed_url: null,
  },
]

const WATCH_PROGRESS = {
  material_id: 'm1',
  student_id: 's1',
  student_name: 'أحمد علي',
  duration_seconds: 600,
  watched_seconds: 30,
  watch_pct: 5,
  segments_count: 1,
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
    if (url.includes('/teacher/hub')) {
      return jsonResponse({
        business: {
          expected_piasters: 0, collected_piasters: 0, remaining_piasters: 0,
          paid_students: 0, unpaid_students: 0, per_group: [], top_unpaid: [],
        },
        today_sessions: [], unscheduled_groups: [],
        alerts: { late_payers: [], many_absences: [] },
        needs_follow_up: [], pending_homework: { count: 0, items: [] },
        week_summary: {
          week_start: '2026-12-05', week_end: '2026-12-11', sessions: 0,
          attendance_rate_pct: null, collected_piasters: 0,
        },
        assistants: [],
      })
    }
    if (url.includes('/watch-progress')) return jsonResponse(WATCH_PROGRESS)
    if (url.includes('/watch-segments')) return jsonResponse(WATCH_PROGRESS)
    if (url.includes('/learning-materials/m1/watch')) {
      return jsonResponse({
        watch_url: '/api/v1/stream/token123',
        expires_in_seconds: 900,
        mime_type: 'video/mp4',
        title: 'درس مرفوع قديم',
      })
    }
    if (url.includes('/learning-materials/link')) {
      return jsonResponse(MATERIALS[2], 201)
    }
    const single = MATERIALS.find((m) => url.includes(`/learning-materials/${m.id}`))
    if (single) return jsonResponse(single)
    if (url.includes('/learning-materials')) {
      return jsonResponse({ items: MATERIALS, total: MATERIALS.length, page: 1, per_page: 20 })
    }
    if (url.includes('/groups')) {
      return jsonResponse({
        items: [{
          id: 'g1', organization_id: ORG_ID, branch_id: 'b1',
          teacher_user_id: 'user-2', name: 'مجموعة أ', grade_level: 'prep1',
          schedule_note: null, student_count: 2,
          created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
        }],
        total: 1, page: 1, per_page: 100,
      })
    }
    if (url.includes('/me/student')) {
      return jsonResponse({
        id: 's1', organization_id: ORG_ID, branch_id: 'b1',
        full_name: 'أحمد علي', phone: '01011111111', parent_phone: '01022222222',
        grade_level: 'prep1', notes: null,
        created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
      })
    }
    if (url.includes(`/organizations/${ORG_ID}`) && !url.includes('/members')) {
      return jsonResponse({
        id: ORG_ID, name: 'مركز النور', slug: 'al-nour', phone: '01000000000',
        address: 'منطي', subscription_status: 'active', settings: {},
      })
    }
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, bodies }
}

async function loginAs(user: ReturnType<typeof userEvent.setup>, email: string) {
  await user.type(await screen.findByPlaceholderText('name@example.com'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

async function openLessonsAsTeacher(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /فتح صفحة الواجبات/ })).toBeInTheDocument(),
  )
  const nav = screen.getByLabelText('القائمة الرئيسية')
  await user.click(within(nav).getByText('الدروس'))
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'الدروس' })).toBeInTheDocument(),
  )
  await waitFor(() => expect(screen.getByText('درس مرفوع قديم')).toBeInTheDocument())
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('isVideoUploadEnabled', () => {
  it('is off by default and for falsey values', () => {
    expect(isVideoUploadEnabled({})).toBe(false)
    for (const v of ['', 'false', '0', 'no', 'off', 'FALSE']) {
      expect(isVideoUploadEnabled({ VITE_VIDEO_UPLOAD_ENABLED: v })).toBe(false)
    }
  })

  it('is on only for explicit true values', () => {
    for (const v of ['true', 'TRUE', '1', 'yes', 'on', ' true ']) {
      expect(isVideoUploadEnabled({ VITE_VIDEO_UPLOAD_ENABLED: v })).toBe(true)
    }
  })
})

describe('lessonEmbedUrl', () => {
  it('normalises every YouTube link shape to youtube-nocookie', () => {
    const expected =
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
    ]) {
      expect(lessonEmbedUrl('youtube', null, link)).toBe(expected)
    }
    // A backend embed_url on the plain host is normalised too.
    expect(
      lessonEmbedUrl('youtube', 'https://www.youtube.com/embed/dQw4w9WgXcQ', null),
    ).toBe(expected)
  })

  it('normalises every Drive link shape to /preview', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUv'
    const expected = `https://drive.google.com/file/d/${id}/preview`
    for (const link of [
      `https://drive.google.com/file/d/${id}/view?usp=sharing`,
      `https://drive.google.com/file/d/${id}/preview`,
      `https://drive.google.com/open?id=${id}`,
      `https://drive.google.com/uc?id=${id}&export=download`,
    ]) {
      expect(lessonEmbedUrl('drive', null, link)).toBe(expected)
    }
  })

  it('returns null for uploads and unusable links', () => {
    expect(lessonEmbedUrl('upload', null, null)).toBeNull()
    expect(lessonEmbedUrl('youtube', null, 'https://example.com/video')).toBeNull()
    expect(lessonEmbedUrl('drive', null, 'not a url')).toBeNull()
    expect(lessonEmbedUrl('youtube', null, null)).toBeNull()
  })

  it('appends enablejsapi with the right separator', () => {
    expect(withEnableJsApi('https://www.youtube-nocookie.com/embed/x?rel=0')).toBe(
      'https://www.youtube-nocookie.com/embed/x?rel=0&enablejsapi=1',
    )
    expect(withEnableJsApi('https://www.youtube-nocookie.com/embed/x')).toBe(
      'https://www.youtube-nocookie.com/embed/x?enablejsapi=1',
    )
    expect(withEnableJsApi('https://x/embed?a=1&enablejsapi=1')).toBe(
      'https://x/embed?a=1&enablejsapi=1',
    )
  })
})

describe('honest external-video copy (ar + en)', () => {
  it('says click-through and screenshots cannot be fully blocked', () => {
    expect(STRING_TABLES.ar.lessonSourceNoteLinkOnly).toContain('لقطة شاشة')
    expect(STRING_TABLES.ar.lessonSourceNoteLinkOnly).toContain('خارج التطبيق')
    expect(STRING_TABLES.en.lessonSourceNoteLinkOnly).toContain('screenshots')
    expect(STRING_TABLES.en.lessonSourceNoteLinkOnly).toContain('outside the app')
    expect(STRING_TABLES.ar.lessonLinkWatchNote).toContain('لقطات الشاشة')
    expect(STRING_TABLES.en.lessonLinkWatchNote).toContain('screenshots')
  })

  it('warns that private YouTube / unshared Drive links will not play', () => {
    expect(STRING_TABLES.ar.lessonLinkHintYoutube).toContain('unlisted')
    expect(STRING_TABLES.en.lessonLinkHintYoutube).toContain('private video will not play')
    expect(STRING_TABLES.en.lessonLinkHintDrive).toContain('Anyone with the link can view')
  })
})

describe('lessons page with upload flag OFF (default)', () => {
  it('is link-only: no upload option, no file field, creates a Drive link lesson', async () => {
    window.history.pushState({}, '', '/')
    const { calls, bodies } = installFetch(ME_TEACHER)
    const user = userEvent.setup()
    const { container } = render(<App />)
    await loginAs(user, 'teacher@example.com')
    await openLessonsAsTeacher(user)

    // The pre-existing uploaded lesson still lists with its badge.
    expect(screen.getByText('رفع ملف فيديو')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'إضافة درس' }))
    const source = screen.getByLabelText('مصدر الدرس') as HTMLSelectElement
    expect([...source.options].map((o) => o.value)).toEqual(['drive', 'youtube'])
    expect(container.querySelector('input[type="file"]')).toBeNull()
    // Honest limit copy is shown to the teacher.
    expect(screen.getByText(/لا يمكن منع الطالب تمامًا/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('عنوان الدرس'), 'درس درايف جديد')
    await user.selectOptions(source, 'drive')
    await user.type(
      screen.getByLabelText('رابط فيديو الدرس'),
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing',
    )
    await user.click(screen.getByRole('button', { name: 'إضافة درس من رابط' }))
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('POST') && c.includes('/learning-materials/link')),
      ).toBe(true),
    )
    expect(bodies.some((b) => b.includes('"source_type":"drive"'))).toBe(true)
    expect(calls.some((c) => c.includes('/learning-materials/upload'))).toBe(false)
    await waitFor(() => expect(screen.getByText('تمت إضافة الدرس برابط')).toBeInTheDocument())
  })
})

describe('lessons page with upload flag ON', () => {
  it('brings the upload option and file field back (code kept)', async () => {
    vi.stubEnv('VITE_VIDEO_UPLOAD_ENABLED', 'true')
    window.history.pushState({}, '', '/')
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await openLessonsAsTeacher(user)

    await user.click(screen.getByRole('button', { name: 'رفع درس' }))
    const source = screen.getByLabelText('مصدر الدرس') as HTMLSelectElement
    expect([...source.options].map((o) => o.value)).toEqual(['upload', 'drive', 'youtube'])
    expect(screen.getByLabelText(/ملف الفيديو/)).toBeInTheDocument()
  })
})

describe('watch page with upload flag OFF (default)', () => {
  async function openWatch(materialId: string) {
    window.history.pushState({}, '', '/')
    const harness = installFetch(ME_STUDENT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'student@example.com')
    await waitFor(() => expect(screen.getByText(/أهلاً يا/)).toBeInTheDocument())
    window.history.pushState({}, '', `/watch/${materialId}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    return harness
  }

  it('plays a YouTube link lesson in a nocookie embed with the student watermark', async () => {
    await openWatch('m2')
    const embed = await screen.findByTestId('lesson-embed')
    expect(embed.getAttribute('src')).toContain(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
    expect(embed.getAttribute('src')).toContain('enablejsapi=1')
    expect(screen.getByTestId('lesson-watermark')).toHaveTextContent('أحمد علي')
    expect(screen.getByText(/لقطات الشاشة وتسجيل الشاشة لا يمكن منعها تمامًا/)).toBeInTheDocument()
  })

  it('plays a Drive link lesson in a /preview embed with the student watermark', async () => {
    await openWatch('m3')
    const embed = await screen.findByTestId('lesson-embed')
    expect(embed).toHaveAttribute(
      'src',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview',
    )
    expect(screen.getByTestId('lesson-watermark')).toHaveTextContent('أحمد علي')
    expect(screen.getByText(/تتبّع المشاهدة غير متاح لروابط Drive/)).toBeInTheDocument()
  })

  it('still plays an already-uploaded lesson and reports played segments', async () => {
    const { calls, bodies } = await openWatch('m1')
    const video = (await screen.findByTestId('lesson-video')) as HTMLVideoElement
    expect(video.getAttribute('src')).toContain('/api/v1/stream/token123')
    expect(screen.getByTestId('lesson-watermark')).toHaveTextContent('أحمد علي')

    // Really-played interval 0s → 30s is reported to the backend
    // watch-segments endpoint on pause (the heartbeat path).
    let currentTime = 0
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => currentTime,
    })
    fireEvent.play(video)
    currentTime = 30
    fireEvent.pause(video)
    await waitFor(() =>
      expect(
        calls.some((c) => c.startsWith('POST') && c.includes('/watch-segments')),
      ).toBe(true),
    )
    expect(bodies.some((b) => b.includes('"start":0') && b.includes('"end":30'))).toBe(true)
  })
})
