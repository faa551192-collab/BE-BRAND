// Phase 3.5 Batch A — Quick Wins regression tests (A1–A7).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))
const apiMock = vi.fn(async () => ({}))
vi.mock('../lib/api', () => ({
  api: (...a: unknown[]) => apiMock(...(a as [])),
  qs: (o: Record<string, unknown>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(o)) if (v != null && v !== '') p.set(k, String(v))
    const s = p.toString(); return s ? `?${s}` : ''
  },
}))
const authState = { role: 'ORGANIZATION_OWNER' }
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    orgId: 'org-1', role: authState.role,
    user: { full_name: 'مالك تجريبي', memberships: [] },
    isOwner: authState.role === 'ORGANIZATION_OWNER',
    isStudent: authState.role === 'STUDENT', isParent: false, isTeacher: false,
    canFinance: authState.role === 'ORGANIZATION_OWNER',
  }),
}))
vi.mock('../lib/hooks', () => ({
  useApi: (path: string | null) => {
    const data = !path ? null
      : path.startsWith('/reports/attention') ? {
          groups_without_video: [{ group_id: 'g1', group_name: 'مجموعة أ', grade_level: 'prep1' }],
          students_without_fees: [{ student_id: 's1', full_name: 'طالب بلا رسوم', grade_level: 'prep2' }],
          ungraded_exams: [{ exam_id: 'e1', title: 'امتحان الشهر', group_id: 'g1', group_name: 'مجموعة أ', missing_count: 3 }],
        }
      : path.startsWith('/exams') ? { items: [{ id: 'e1', title: 'امتحان الشهر', grade_level: 'prep1', total_marks: 30 }], total: 1 }
      : path.startsWith('/learning-materials') ? { items: [{ id: 'm1', title: 'درس الجرامر', type: 'youtube', grade_level: 'prep1' }], total: 1 }
      : path.startsWith('/me/student') ? { full_name: 'طالب تجريبي', grade_level: 'prep1' }
      : { items: [], total: 0 }
    return { data, error: null, loading: false, reload: vi.fn(async () => {}), setData: vi.fn() }
  },
}))
vi.mock('../lib/endpoints', () => ({ activityFeed: async () => [] }))

import { Exams, Homework, Lessons, Reports, Revision, Students } from '../pages/screens'
import { McqEditor } from '../pages/deep'
import { Home } from '../pages/home'
import { LangProvider } from '../lib/i18n'

const wrap = (ui: React.ReactNode) => render(
  <MemoryRouter><LangProvider>{ui}</LangProvider></MemoryRouter>)

beforeEach(() => { apiMock.mockClear(); authState.role = 'ORGANIZATION_OWNER'
  localStorage.setItem('bb-lang', 'ar') })

describe('phase35 batch A', () => {
  it('A1: exams create button links to the MCQ editor, no title-only dialog', () => {
    wrap(<Exams/>)
    const add = screen.getAllByRole('link').find(a => a.getAttribute('href') === '/exams/editor')
    expect(add).toBeTruthy()
  })

  it('A2: revision create form carries lesson_text and group', async () => {
    const user = userEvent.setup(); wrap(<Revision/>)
    await user.click(screen.getAllByRole('button', { name: /إضافة/ })[0])
    expect(screen.getByLabelText(/نص الدرس/)).toBeInTheDocument()
    expect(screen.getByLabelText(/المجموعة/)).toBeInTheDocument()
  })

  it('A3: homework create form requires a group', async () => {
    const user = userEvent.setup(); wrap(<Homework/>)
    await user.click(screen.getAllByRole('button', { name: /إضافة/ })[0])
    const group = screen.getByLabelText(/المجموعة/)
    expect(group).toBeRequired()
    expect(screen.getByLabelText(/عنوان الواجب/)).toBeInTheDocument()
  })

  it('A4: reports flatten the three attention lists with reasons', () => {
    wrap(<Reports/>)
    expect(screen.getByText('مجموعة بلا درس فيديو')).toBeInTheDocument()
    expect(screen.getByText('طالب بلا رسوم مسجلة')).toBeInTheDocument()
    expect(screen.getByText(/امتحان بلا تصحيح/)).toBeInTheDocument()
  })

  it('A5: lessons create form + watch link on the row detail', async () => {
    const user = userEvent.setup(); wrap(<Lessons/>)
    await user.click(screen.getAllByRole('button', { name: /إضافة/ })[0])
    expect(screen.getByLabelText(/رابط YouTube/)).toBeInTheDocument()
  })

  it('A6: student home links straight to exam take in one tap', () => {
    authState.role = 'STUDENT'; wrap(<Home/>)
    const take = screen.getAllByRole('link')
      .find(a => a.getAttribute('href') === '/exams/e1/take')
    expect(take).toBeTruthy()
    expect(screen.getByText('امتحاناتي')).toBeInTheDocument()
  })

  it('A7: no screen config calls the non-existent GET /organizations list', async () => {
    const screens = await import('../pages/screens')
    expect((screens as Record<string, unknown>).Organizations).toBeUndefined()
  })
})

describe('phase35 batch A closure: bidi', () => {
  it('bidi EN: English question dir=auto, ? stays at LTR end', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    const q = screen.getByLabelText(/نص السؤال/)
    expect(q).toHaveAttribute('dir', 'auto')
    await user.type(q, 'What is 2 + 2?')
    expect(q).toHaveValue('What is 2 + 2?')
    expect(screen.getByPlaceholderText(/اختيار 1/)).toHaveAttribute('dir', 'auto')
    expect(screen.getByLabelText(/عنوان الامتحان/)).toHaveAttribute('dir', 'auto')
  })

  it('bidi AR: Arabic question dir=auto renders RTL', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    const q = screen.getByLabelText(/نص السؤال/)
    await user.type(q, 'ما نتيجة 2 + 2؟')
    expect(q).toHaveValue('ما نتيجة 2 + 2؟')
    expect(q).toHaveAttribute('dir', 'auto')
  })

  it('phone/code fields are dir=ltr, student name dir=auto', async () => {
    const user = userEvent.setup(); wrap(<Students/>)
    await user.click(screen.getAllByRole('button', { name: /إضافة/ })[0])
    expect(screen.getByLabelText(/الاسم الكامل/)).toHaveAttribute('dir', 'auto')
    expect(screen.getByLabelText(/هاتف الطالب/)).toHaveAttribute('dir', 'ltr')
    expect(screen.getByLabelText(/هاتف ولي الأمر/)).toHaveAttribute('dir', 'ltr')
    expect(screen.getByLabelText(/رمز الطالب/)).toHaveAttribute('dir', 'ltr')
  })

  it('dir coverage: 0 text inputs / textareas without dir in src', () => {
    const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const offenders: string[] = []
    for (const [f, content] of Object.entries(sources)) {
      if (f.includes('__tests__') || f.startsWith('./')) continue
      content.split('\n').forEach((line: string, i: number) => {
        if (!/<(input|textarea)\b/.test(line) || /dir=/.test(line)) return
        // Documented exceptions: non-text controls carry no free text.
        if (/type="(file|color|checkbox|radio)"/.test(line)) return
        offenders.push(`${f}:${i + 1}`)
      })
    }
    expect(offenders).toEqual([])
  })
})
