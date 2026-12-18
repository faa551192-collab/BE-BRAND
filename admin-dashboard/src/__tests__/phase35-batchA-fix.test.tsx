// Phase 3.5 Batch A Fix Round — bidi regression + editor UX (P0/P1).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ orgId: 'org-1', role: 'ORGANIZATION_OWNER',
    user: { full_name: 'مالك تجريبي', memberships: [] },
    isOwner: true, isStudent: false, isParent: false, isTeacher: false,
    canFinance: true }),
}))
vi.mock('../lib/hooks', () => ({
  useApi: (path: string | null) => ({
    data: path?.startsWith('/reports/attention') ? {
        groups_without_video: [{ group_id: 'g1', group_name: 'مجموعة أ', grade_level: 'prep1' }],
        students_without_fees: [{ student_id: 's1', full_name: 'طالب تجريبي', grade_level: 'prep2' }],
        ungraded_exams: [{ exam_id: 'e1', title: 'امتحان الشهر', group_name: 'مجموعة أ', missing_count: 3 }],
      } : { items: [{ id: 'g1', name: 'مجموعة أ' }], total: 1 },
    error: null, loading: false, reload: vi.fn(async () => {}), setData: vi.fn(),
  }),
}))
vi.mock('../lib/api', () => ({
  api: vi.fn(async () => ({})),
  qs: (o: Record<string, unknown>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(o)) if (v != null && v !== '') p.set(k, String(v))
    const s = p.toString(); return s ? `?${s}` : ''
  },
}))
vi.mock('../lib/endpoints', () => ({ activityFeed: async () => [] }))

import { McqEditor } from '../pages/deep'
import { Reports } from '../pages/screens'
import { LangProvider } from '../lib/i18n'
import { MemoryRouter } from 'react-router-dom'

const wrap = (ui: React.ReactNode) => render(
  <MemoryRouter><LangProvider>{ui}</LangProvider></MemoryRouter>)

describe('batch A fix: bidi', () => {
  it('English question input is dir=auto so ? stays at the LTR end', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    const q = screen.getByLabelText(/نص السؤال/)
    expect(q).toHaveAttribute('dir', 'auto')
    await user.type(q, 'What is 2 + 2?')
    expect(q).toHaveValue('What is 2 + 2?')
    // Options and exam title are free text too.
    expect(screen.getByPlaceholderText(/اختيار 1/)).toHaveAttribute('dir', 'auto')
    expect(screen.getByLabelText(/عنوان الامتحان/)).toHaveAttribute('dir', 'auto')
    // Limited fields stay ltr.
    expect(screen.getByLabelText(/الدرجة الكلية/)).toHaveAttribute('dir', 'ltr')
  })

  it('Arabic question input is dir=auto so ؟ renders in RTL', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    const q = screen.getByLabelText(/نص السؤال/)
    await user.type(q, 'ما نتيجة 2 + 2؟')
    expect(q).toHaveValue('ما نتيجة 2 + 2؟')
    expect(q).toHaveAttribute('dir', 'auto')
  })

  it('no free-text input/textarea in src lacks dir (file/color/checkbox/radio exempt)', () => {
    const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const offenders: string[] = []
    for (const [f, content] of Object.entries(sources)) {
      if (f.includes('__tests__') || f.startsWith('./')) continue
      content.split('\n').forEach((line: string, i: number) => {
        if (!/<(input|textarea)\b/.test(line)) return
        if (/dir=/.test(line)) return
        if (/type="(file|color|checkbox|radio)"/.test(line)) return
        offenders.push(`${f}:${i + 1}: ${line.trim().slice(0, 90)}`)
      })
    }
    expect(offenders).toEqual([])
  })
})

describe('batch A fix: editor UX', () => {
  it('add-question button after each question inserts the next one', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    expect(screen.getAllByLabelText(/نص السؤال/)).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /أضف سؤالًا/ }))
    expect(screen.getAllByLabelText(/نص السؤال/)).toHaveLength(2)
    // One add button per question now.
    expect(screen.getAllByRole('button', { name: /أضف سؤالًا/ })).toHaveLength(2)
  })

  it('empty state at zero questions with CTA, save disabled until a question returns', async () => {
    const user = userEvent.setup(); wrap(<McqEditor/>)
    await user.click(screen.getByRole('button', { name: /حذف السؤال/ }))
    expect(screen.getByText(/لا توجد أسئلة بعد/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /نشر الآن/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /أضف سؤالًا/ }))
    expect(screen.getAllByLabelText(/نص السؤال/)).toHaveLength(1)
  })

  it('save button sits in the sticky-above-dock bar', () => {
    wrap(<McqEditor/>)
    const save = screen.getByRole('button', { name: /نشر الآن/ })
    expect(save.closest('.sticky-above-dock')).not.toBeNull()
  })
})

describe('batch A fix: reports three reasons', () => {
  it('rowsOf surfaces all three attention reasons, not only the first list', () => {
    wrap(<Reports/>)
    const reasons = ['مجموعة بلا درس فيديو', 'طالب بلا رسوم مسجلة']
    for (const r of reasons) expect(screen.getByText(r)).toBeInTheDocument()
    expect(screen.getByText(/امتحان بلا تصحيح \(3 طالب\)/)).toBeInTheDocument()
  })
})
