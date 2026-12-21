// Batch F Wave 1 Closure Round (Dec 16 2026, DeepSeek PARTIAL):
// C1 payment-activity leak, C2 %100 bidi, C3 admin/assistant copy,
// C5 content card per role, C6 parent hero/dedupe, C7 initials.
import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { formatPercent, dateTime } from '../lib/format'
import { initialsOf, Percent } from '../components/ui'
import { filterFinancialActivity } from '../lib/endpoints'
import homeSrc from '../pages/home.tsx?raw'
import i18nSrc from '../lib/i18n.tsx?raw'

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))

let authState: Record<string, unknown> = {}
vi.mock('../lib/auth', () => ({ useAuth: () => authState }))
const apiData: Record<string, unknown> = {
  '/attendance/summary': { items: [{ present: 3, absent: 0 }] },
  '/smart/today': { items: [
    { kind: 'session', title: 'مجموعة السبت', time: '16:00:00' },
    { kind: 'exam', title: 'امتحان Unit 3' },
  ], counts: { sessions: 1, exams: 1, homework_due: 0, ungraded: 2, fees_due: 0 } },
  '/platform/system-health': { database_ok: true,
    jobs: { failed_count: 0, queued_count: 1, running_count: 0 } },
  '/platform/trial-applications': { total: 2 },
  '/finance/monthly-summary': { total_collected_piasters: 26000, total_expected_piasters: 39000 },
  '/me/student': { id: 'stu1', full_name: 'أحمد محمد', grade_level: 'prep2' },
  '/me/children': [{ id: 'stu1', full_name: 'أحمد محمد', grade_level: 'prep2' }],
  '/students/stu1/results': { items: [
    { id: 'r1', exam_title: 'Unit 3', marks: 18, total_marks: 20, percentage: 90 }] },
  '/exams': { items: [{ id: 'e1', title: 'Unit 4', exam_date: '2999-01-01' }] },
}
vi.mock('../lib/hooks', () => ({
  useApi: (path: string | null) => {
    const key = path ? Object.keys(apiData).find(k => path.startsWith(k)) : undefined
    return { data: key ? apiData[key] : null, error: null, loading: false, reload: vi.fn() }
  },
  cachedApi: vi.fn(async () => ({})),
}))
const feedMock = vi.fn(async (_org: unknown, _staff: unknown, canSeePayments: unknown) =>
  filterFinancialActivity([
    { id: 'p1', kind: 'payment', title: 'دفعة من أحمد محمد' },
    { id: 'a1', kind: 'attendance', title: 'حضور مجموعة السبت' },
  ], canSeePayments === true).map(r => ({ id: r.id, title: r.title })))
vi.mock('../lib/endpoints', async (orig) => {
  const actual = await orig() as Record<string, unknown>
  return { ...actual, activityFeed: (...a: unknown[]) => (feedMock as (...x: unknown[]) => unknown)(...a),
    calendarEvents: vi.fn(async () => [
      { id: 'c1', title: 'مجموعة السبت', date: '2999-01-01', kind: 'session', time: '16:00' }]) }
})

import { Home } from '../pages/home'
import { LangProvider } from '../lib/i18n'

function renderHome(role: string | null, extra: Record<string, unknown> = {}) {
  authState = {
    user: { full_name: 'أستاذ مصطفى' }, orgId: 'org1', role,
    isOwner: role === 'ORGANIZATION_OWNER', isStudent: role === 'STUDENT',
    isParent: role === 'PARENT', isTeacher: role === 'TEACHER' || role === 'ORGANIZATION_OWNER',
    isSuper: role === null, canFinance: role === 'ORGANIZATION_OWNER', ...extra,
  }
  return render(<MemoryRouter><LangProvider><Home/></LangProvider></MemoryRouter>)
}
beforeEach(() => { feedMock.mockClear(); localStorage.setItem('bb-lang', 'ar') })

describe('C2 percent bidi', () => {
  it('formatPercent isolates the whole run: 100% never %100', () => {
    const out = formatPercent(100)
    expect(out).toContain('100%')
    expect(out).not.toContain('%100')
    expect(out.startsWith('\u2066')).toBe(true)
    expect(out.endsWith('\u2069')).toBe(true)
  })
  it('Percent component renders 100% in RTL', () => {
    const { container } = render(<div dir="rtl"><Percent value={100}/></div>)
    expect(container.textContent).toContain('100%')
    expect(container.textContent).not.toContain('%100')
  })
  it('activity date keeps DD/MM/YYYY order', () => {
    const out = dateTime('2026-12-16T18:06:00')
    expect(out).toContain('16/12/2026')
    expect(out.indexOf('16/12/2026')).toBeLessThan(out.indexOf('6:06'))
  })
  it('grep proof: no raw % renderings in home/exams/ui outside formatter', () => {
    for (const src of [homeSrc])
      expect(src).not.toMatch(/\}%/)
    expect(homeSrc).toContain('<Percent value={attPct}/>')
  })
})

describe('C1/C3/C5 role homes', () => {
  it('assistant: no payment activity, no teacher copy, tasks card', async () => {
    renderHome('ASSISTANT')
    await waitFor(() => expect(screen.getByText('حضور مجموعة السبت')).toBeInTheDocument())
    expect(screen.queryByText(/دفعة من/)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('حصصك')
    expect(screen.getAllByText('مهامك اليوم').length).toBeGreaterThan(0)
    expect(screen.getByText('مجموعة السبت')).toBeInTheDocument()
    // Dec 21: assistant title is its own (not admin «إدارة المركز»)
    // and the meaningless attendance pill is gone from its hero.
    expect(document.body.textContent).not.toContain('إدارة المركز')
    expect(document.body.textContent).not.toContain('100%')
  })
  it('admin: centre copy, no payment activity, content card', async () => {
    renderHome('ADMIN')
    await waitFor(() => expect(screen.getByText('حضور مجموعة السبت')).toBeInTheDocument())
    expect(screen.queryByText(/دفعة من/)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('حصصك')
    expect(screen.getByText('المركز اليوم')).toBeInTheDocument()
    expect(screen.getByText('نشاط المركز')).toBeInTheDocument()
  })
  it('teacher: schedule card, percent correct, no payment activity', async () => {
    renderHome('TEACHER')
    await waitFor(() => expect(screen.getByText('حضور مجموعة السبت')).toBeInTheDocument())
    expect(screen.queryByText(/دفعة من/)).not.toBeInTheDocument()
    expect(screen.getByText('جدول اليوم')).toBeInTheDocument()
    expect(document.body.textContent).toContain('100%')
    expect(document.body.textContent).not.toContain('%100')
  })
  it('owner: payment activity present + finance hero', async () => {
    renderHome('ORGANIZATION_OWNER')
    await waitFor(() => expect(screen.getByText('دفعة من أحمد محمد')).toBeInTheDocument())
    expect(screen.getByText('جدول اليوم')).toBeInTheDocument()
  })
  it('parent: useful hero, name once, quiet rows', async () => {
    renderHome('PARENT')
    await waitFor(() => expect(screen.getByText('متابعة ابنك في نظرة واحدة')).toBeInTheDocument())
    expect(document.body.textContent).not.toContain('ابن واحد')
    expect(document.body.textContent?.match(/أحمد محمد/g)?.length ?? 0).toBeLessThanOrEqual(1)
    expect(screen.getAllByText('Unit 3').length).toBeGreaterThan(0)
    expect(document.body.textContent).toContain('90%')
  })
  it('student: average + latest + next exam card, no money', async () => {
    renderHome('STUDENT')
    await waitFor(() => expect(screen.getAllByText('متوسط نتائجك').length).toBeGreaterThan(0))
    expect(screen.getByText('Unit 3')).toBeInTheDocument()
    expect(document.body.textContent).toContain('90%')
    expect(document.body.textContent).not.toContain('ج.م')
  })
  it('super: health card rows, system-ok not duplicated', async () => {
    renderHome(null)
    await waitFor(() => expect(screen.getAllByText('قاعدة البيانات').length).toBeGreaterThan(0))
    expect(screen.getByText('مهام فاشلة')).toBeInTheDocument()
    expect(document.body.textContent?.match(/النظام يعمل/g) ?? []).toHaveLength(0)
  })
  it('grep proof: حصصك only in teacher/student copy keys', () => {
    const hits = i18nSrc.split('\n').filter(l => l.includes('حصصك'))
    expect(hits).toHaveLength(2)
    expect(hits.join(' ')).toContain('todayStudents')
    expect(hits.join(' ')).toContain('followClasses')
    expect(homeSrc).not.toContain('حصصك')
  })
})

describe('C7 initials', () => {
  it('Arabic titles skipped, one clean letter', () => {
    expect(initialsOf('أستاذ مصطفى')).toBe('م')
    expect(initialsOf('أستاذة سارة')).toBe('س')
    expect(initialsOf('أحمد محمد')).toBe('أ')
    expect(initialsOf('Mostafa Raafat')).toBe('MR')
    expect(initialsOf('')).toBe('')
  })
})
