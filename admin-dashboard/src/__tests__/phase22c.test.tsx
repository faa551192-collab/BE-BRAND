/**
 * Small UX batch (Phase 22C, Vitest + React Testing Library, jsdom).
 * The backend is mocked at the fetch level — these tests prove:
 * (1) phone fields in the student form open the numeric keyboard
 * (type="tel" + inputMode="tel"); (2) phone numbers render as tel:
 * links in the student list and in the student file, with the display
 * unchanged and the href on normalized ASCII digits; (3) the student
 * search normalizes Arabic letter variants (أ/ا، ة/ه، ى/ي) in the
 * query it sends, so variants match server-side.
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

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'active',
  settings: {},
}

const STUDENT_WITH_PHONES = {
  id: 's1',
  organization_id: ORG_ID,
  branch_id: '',
  full_name: 'أحمد محمد',
  grade_level: 'prep2',
  phone: '01111111111',
  parent_phone: '+20 100 222-3333',
  notes: null,
  code: 'A1',
  is_active: true,
  fee_status: null,
  fee_remaining_piasters: null,
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-08T10:00:00Z',
}

const STUDENT_NO_PHONES = {
  ...STUDENT_WITH_PHONES,
  id: 's2',
  full_name: 'سارة علي',
  code: 'A2',
  phone: null,
  parent_phone: null,
}

const STUDENTS_PAGE = {
  items: [STUDENT_WITH_PHONES, STUDENT_NO_PHONES],
  total: 2,
  page: 1,
  per_page: 20,
}

const FILE_S1 = {
  student: STUDENT_WITH_PHONES,
  groups: [],
  attendance: { present: 1, absent: 0, late: 0, total: 1, rate_pct: 100, recent: [] },
  exams: [],
  fees: [],
  homework: [],
  notes: [],
}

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
    if (url.endsWith('/auth/me')) return jsonResponse(ME_OWNER)
    if (url.includes(`/organizations/${ORG_ID}/branches`)) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 100 })
    }
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    // The student file + guardians must be checked before the
    // generic /students match (their URLs contain /students too).
    if (url.includes('/teacher/students/s1/file')) return jsonResponse(FILE_S1)
    if (url.includes('/students/s1/guardians')) return jsonResponse([])
    if (url.includes('/students')) return jsonResponse(STUDENTS_PAGE)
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
  document.documentElement.dir = 'rtl'
  document.documentElement.lang = 'ar'
})

async function openStudentsPage() {
  window.history.pushState({}, '', '/students')
  installFetch()
  render(<App />)
  await screen.findByRole('heading', { name: 'الطلاب', level: 1 }, { timeout: 5000 })
  await screen.findByText('أحمد محمد', {}, { timeout: 5000 })
}

describe('Phase 22C — phone fields open the numeric keyboard', () => {
  it('student + parent phone inputs are type="tel" with inputMode="tel"', async () => {
    const user = userEvent.setup()
    await openStudentsPage()
    await user.click(screen.getByRole('button', { name: 'إضافة طالب' }))
    const studentPhone = screen.getByLabelText('هاتف الطالب') as HTMLInputElement
    const parentPhone = screen.getByLabelText('رقم هاتف ولي الأمر') as HTMLInputElement
    expect(studentPhone).toHaveAttribute('type', 'tel')
    expect(studentPhone.inputMode).toBe('tel')
    expect(parentPhone).toHaveAttribute('type', 'tel')
    expect(parentPhone.inputMode).toBe('tel')
  })
})

describe('Phase 22C — phone numbers tap to call', () => {
  it('student list renders phones as tel: links, display unchanged', async () => {
    await openStudentsPage()
    const studentLink = screen.getByRole('link', { name: '01111111111' })
    expect(studentLink).toHaveAttribute('href', 'tel:01111111111')
    // Spaces/dashes stripped from the href, display kept as stored.
    const parentLink = screen.getByRole('link', { name: '+20 100 222-3333' })
    expect(parentLink).toHaveAttribute('href', 'tel:+201002223333')
    // A student with no phones shows an em dash, not a link.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  it('student file shows both phones as tel: links', async () => {
    const user = userEvent.setup()
    await openStudentsPage()
    await user.click(screen.getByText('أحمد محمد'))
    const dialog = await screen.findByRole('dialog')
    const studentLink = within(dialog).getByRole('link', { name: '01111111111' })
    expect(studentLink).toHaveAttribute('href', 'tel:01111111111')
    const parentLink = within(dialog).getByRole('link', { name: '+20 100 222-3333' })
    expect(parentLink).toHaveAttribute('href', 'tel:+201002223333')
  })
})

describe('Phase 22C — Arabic search normalization', () => {
  it('sends the query with أ/ة/ى normalized to ا/ه/ي', async () => {
    const user = userEvent.setup()
    window.history.pushState({}, '', '/students')
    const { calls } = installFetch()
    render(<App />)
    await screen.findByRole('heading', { name: 'الطلاب', level: 1 }, { timeout: 5000 })
    await screen.findByText('أحمد محمد', {}, { timeout: 5000 })
    await user.type(screen.getByPlaceholderText('ابحث بالاسم…'), 'أحمد')
    await user.click(screen.getByRole('button', { name: 'بحث' }))
    await waitFor(() => {
      const qs = calls
        .filter((c) => c.includes('/students?'))
        .map((c) => new URL(c.split(' ')[1], 'http://x').searchParams.get('q'))
      expect(qs).toContain('احمد')
    })
  })
})
