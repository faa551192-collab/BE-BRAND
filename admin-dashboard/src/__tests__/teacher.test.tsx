/**
 * Teacher experience tests (Phase 11, Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level with real API shapes — these tests
 * prove the teacher workspace renders the teacher's own groups, today's
 * attendance status, and recent exams, and that the nav/landing are gated by
 * role. The real backend is exercised by the smoke check in
 * docs/PHASE11_TEACHER_EXPERIENCE.md.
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

const GROUPS_PAGE = {
  items: [
    {
      id: 'g1',
      organization_id: ORG_ID,
      teacher_user_id: 'user-2',
      name: 'مجموعة أ',
      grade_level: 'prep1',
      schedule_note: 'السبت 10ص',
      student_count: 12,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
    {
      id: 'g2',
      organization_id: ORG_ID,
      teacher_user_id: 'user-2',
      name: 'مجموعة ب',
      grade_level: 'prep2',
      schedule_note: null,
      student_count: 8,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 100,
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
    {
      id: 'e2',
      organization_id: ORG_ID,
      group_id: null,
      group_name: null,
      title: 'امتحان عام',
      total_marks: 20,
      exam_date: null,
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  per_page: 5,
}

const ENROLLMENTS_G2 = [
  {
    group_id: 'g2',
    student_id: 's2',
    full_name: 'سارة علي',
    grade_level: 'prep2',
    enrolled_at: '2026-12-08T10:00:00Z',
  },
]

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'active',
  settings: {},
}

// Phase 18: the teacher home is one GET /teacher/hub call now. The
// fixture mirrors GROUPS_PAGE/EXAMS_PAGE above: g1 (12 students) was
// recorded today, g2 (8 students) was not.
const HUB_BUSINESS = {
  expected_piasters: 150000,
  collected_piasters: 100000,
  remaining_piasters: 50000,
  paid_students: 8,
  unpaid_students: 4,
  per_group: [],
  top_unpaid: [],
}

const HUB_TEACHER = {
  business: HUB_BUSINESS,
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
  unscheduled_groups: [],
  alerts: { late_payers: [], many_absences: [] },
  needs_follow_up: [],
  pending_homework: { count: 0, items: [] },
  week_summary: {
    week_start: '2026-12-05',
    week_end: '2026-12-11',
    sessions: 2,
    attendance_rate_pct: 90,
    collected_piasters: 10000,
  },
  assistants: [],
}

const HUB_ASSISTANT = {
  ...HUB_TEACHER,
  business: null,
  week_summary: { ...HUB_TEACHER.week_summary, collected_piasters: null },
}

const HUB_EMPTY = {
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
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(
  me: typeof ME_TEACHER | typeof ME_ASSISTANT | typeof ME_OWNER,
  opts: { groups?: typeof GROUPS_PAGE; hub?: typeof HUB_TEACHER | typeof HUB_EMPTY } = {},
) {
  const calls: string[] = []
  const groups = opts.groups ?? GROUPS_PAGE
  const hub =
    opts.hub ?? (me === ME_ASSISTANT ? HUB_ASSISTANT : HUB_TEACHER)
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
    if (url.includes('/teacher/hub')) return jsonResponse(hub)
    // Enrollments must be checked before the generic /groups match.
    if (url.includes('/enrollments')) return jsonResponse(ENROLLMENTS_G2)
    if (url.includes('/groups')) return jsonResponse(groups)
    if (url.includes('/exams')) return jsonResponse(EXAMS_PAGE)
    if (url.includes('/attendance')) {
      // Today's check: group g1 was recorded today, g2 was not.
      const parsed = new URL(url)
      const groupId = parsed.searchParams.get('group_id')
      const total = groupId === 'g1' ? 1 : 0
      return jsonResponse({ items: [], total, page: 1, per_page: 1 })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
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
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('teacher home', () => {
  it('renders my groups, today attendance status, and recent exams', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')

    // Heading (h1) + stats: 2 groups, 20 students, 1 of 2 recorded today.
    // (The page also has an h2 "مجموعاتي" section — pin the h1 by level.)
    expect(
      await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 }, { timeout: 5000 }),
    ).toBeInTheDocument()
    // Stat values count up (AnimatedValue, 700ms) — wait for exact finals.
    expect(await screen.findByText('20', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('1 / 2', {}, { timeout: 5000 })).toBeInTheDocument()
    // Groups and their attendance status.
    expect(screen.getByText('مجموعة أ')).toBeInTheDocument()
    expect(screen.getByText('مجموعة ب')).toBeInTheDocument()
    expect(screen.getByText('تم التسجيل اليوم')).toBeInTheDocument()
    expect(screen.getByText('لم يُسجَّل بعد')).toBeInTheDocument()
    // Recent exams.
    expect(screen.getByText('امتحان الوحدة الأولى')).toBeInTheDocument()
    expect(screen.getByText('امتحان عام')).toBeInTheDocument()
    // Only the pending group offers a quick "record attendance" action.
    expect(screen.getByRole('link', { name: /تسجيل الحضور/ })).toHaveAttribute(
      'href',
      '/attendance?group_id=g2',
    )
  })

  it('shows the empty state when the teacher has no groups yet', async () => {
    installFetch(ME_TEACHER, {
      groups: { items: [], total: 0, page: 1, per_page: 100 },
      hub: HUB_EMPTY,
    })
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    expect(
      await screen.findByText(/لا توجد مجموعات مرتبطة بك بعد/),
    ).toBeInTheDocument()
    expect(screen.getByText('0 / 0')).toBeInTheDocument()
  })

  it('lands an assistant on the same workspace (org groups, attendance recording)', async () => {
    installFetch(ME_ASSISTANT)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'assistant@example.com')
    expect(await screen.findByRole('heading', { name: 'المجموعات' })).toBeInTheDocument()
    expect(screen.getByText('مجموعة أ')).toBeInTheDocument()
    expect(screen.getByText('لم يُسجَّل بعد')).toBeInTheDocument()
    // Assistants can record attendance too.
    expect(screen.getByRole('link', { name: /تسجيل الحضور/ })).toBeInTheDocument()
  })

  it('lands an owner on the admin dashboard, not the teacher workspace', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument()
    // Phase 21B: the dashboard now shows today's sessions too (with
    // the recorded-today badge), so the teacher workspace is proven
    // by its own heading being absent, not by that badge.
    expect(screen.queryByRole('heading', { name: 'مجموعاتي', level: 1 })).toBeNull()
  })
})

describe('teacher navigation', () => {
  it('hides Organizations and Finance for a TEACHER, keeps the teacher pages', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).queryByText('المنظمات')).toBeNull()
    expect(within(nav).queryByText('المالية')).toBeNull()
    expect(within(nav).getByText('مجموعاتي')).toBeInTheDocument()
    expect(within(nav).getByText('الطلاب')).toBeInTheDocument()
    expect(within(nav).getByText('الحضور')).toBeInTheDocument()
    expect(within(nav).getByText('الامتحانات والدرجات')).toBeInTheDocument()
  })

  it('shows Organizations and Finance for an ORGANIZATION_OWNER', async () => {
    installFetch(ME_OWNER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'owner@example.com')
    await screen.findByRole('heading', { name: 'لوحة التحكم' })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('المنظمات')).toBeInTheDocument()
    expect(within(nav).getByText('المالية')).toBeInTheDocument()
  })
})

describe('attendance deep link', () => {
  it('preselects the group from ?group_id= when coming from the teacher home', async () => {
    installFetch(ME_TEACHER)
    const user = userEvent.setup()
    render(<App />)
    await loginAs(user, 'teacher@example.com')
    // Login lands on the teacher home; follow its quick "record attendance"
    // link for the pending group (href /attendance?group_id=g2).
    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    // The skeleton header carries the same title; wait for the real
    // quick-action link (with the group deep link) before clicking.
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('link', { name: /تسجيل الحضور/ })
          .some((a) => a.getAttribute('href')?.includes('group_id=g2')),
      ).toBe(true),
    )
    await user.click(
      screen
        .getAllByRole('link', { name: /تسجيل الحضور/ })
        .find((a) => a.getAttribute('href')?.includes('group_id=g2')) as HTMLElement,
    )
    // The record form opens with group g2 selected and its students listed.
    await waitFor(() => {
      expect(screen.getByDisplayValue('مجموعة ب · تانية إعدادي')).toBeInTheDocument()
    })
    expect(await screen.findByText('سارة علي')).toBeInTheDocument()
  })
})
