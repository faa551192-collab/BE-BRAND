/**
 * Assistants management tests (Phase 18).
 *
 * The hub returns the assistants list only for OWNER/ADMIN, and the
 * current routing lands owners on the Dashboard — so this file renders
 * TeacherHome directly with an owner auth context (mocked useAuth)
 * instead of going through the login flow. If routing later exposes
 * TeacherHome to owners, this section becomes reachable for real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider } from '../lib/i18n'
import { queryClient } from '../lib/queryClient'
import TeacherHome from '../pages/TeacherHome'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    org: {
      organizationId: ORG_ID,
      role: 'ORGANIZATION_OWNER',
      membership: { organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' },
    },
    user: { id: 'user-1', email: 'owner@example.com', full_name: 'مالك المنظمة' },
    canManageOrg: true,
    canManageStudents: true,
    canRecordAttendance: true,
    assistantJob: null,
  }),
}))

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
    sessions: 1,
    attendance_rate_pct: 100,
    collected_piasters: 0,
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

const EXAMS_PAGE = { items: [], total: 0, page: 1, per_page: 5 }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const calls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.includes('/teacher/hub')) return jsonResponse(HUB)
    if (url.includes('/exams')) return jsonResponse(EXAMS_PAGE)
    if (url.includes('/members') && init?.method === 'POST') {
      return jsonResponse(
        {
          user_id: 'u10',
          email: 'new-asst@example.com',
          full_name: 'مساعد جديد',
          role: 'ASSISTANT',
          assistant_job: 'grades',
        },
        201,
      )
    }
    if (url.includes('/members/') && url.includes('/job') && init?.method === 'PATCH') {
      return jsonResponse({
        user_id: 'u9',
        email: 'asst@example.com',
        full_name: 'مساعد أول',
        role: 'ASSISTANT',
        assistant_job: 'fees',
      })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderHome() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LanguageProvider>
          <TeacherHome />
        </LanguageProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('assistants management', () => {
  it('lists assistants with job badges and creates one with a job', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    renderHome()

    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    expect(await screen.findByText('المساعدون')).toBeInTheDocument()
    const row = screen.getByText('مساعد أول').closest('li')
    expect(row).not.toBeNull()
    expect(within(row as HTMLElement).getByText('تسجيل الحضور', { selector: 'span' })).toBeInTheDocument()

    // Create a grades-job assistant.
    await user.type(screen.getByLabelText(/البريد الإلكتروني/), 'new-asst@example.com')
    await user.type(screen.getByLabelText(/كلمة المرور/), 'secret123')
    await user.type(screen.getByLabelText('الاسم الكامل'), 'مساعد جديد')
    await user.selectOptions(screen.getByLabelText('المهمة'), 'grades')
    await user.click(screen.getByRole('button', { name: /إضافة مساعد/ }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes(`/organizations/${ORG_ID}/members`) &&
            !c.includes('/job'),
        ),
      ).toBe(true),
    )
    const post = calls.find((c) => c.startsWith('POST') && c.includes('/members'))
    expect(post).toBeDefined()
  })

  it('changes an assistant job', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    renderHome()

    await screen.findByRole('heading', { name: 'مجموعاتي', level: 1 })
    // The per-assistant job select (labelled with the assistant name).
    await user.selectOptions(
      await screen.findByLabelText('المهمة — مساعد أول'),
      'fees',
    )
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes(`/organizations/${ORG_ID}/members/u9/job`),
        ),
      ).toBe(true),
    )
  })
})
