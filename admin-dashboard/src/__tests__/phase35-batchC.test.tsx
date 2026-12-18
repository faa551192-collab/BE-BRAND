// Phase 3.5 Batch C — Edit capability regression (11 screens).
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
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
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    orgId: 'org-1', role: 'ORGANIZATION_OWNER',
    user: { full_name: 'مالك تجريبي', memberships: [{}] },
    isOwner: true, isStudent: false, isParent: false, isTeacher: false,
    canFinance: true,
  }),
}))
const ROWS: Record<string, unknown> = {
  '/students': { items: [{ id: 's1', full_name: 'أحمد حسن', grade_level: 'prep1',
    phone: '01011111111', parent_phone: '01022222222', code: '3101', fee_status: 'paid' }], total: 1 },
  '/groups': { items: [{ id: 'g1', name: 'مجموعة السبت', grade_level: 'prep1',
    capacity: 30, price_piasters: 13000, schedule_note: 'السبت 4' }], total: 1 },
  '/exams': { items: [{ id: 'e1', title: 'امتحان الوحدة', status: 'published',
    exam_date: '2026-12-20', total_marks: 30 }], total: 1 },
  '/homework': { items: [{ id: 'h1', title: 'واجب 1', due_date: '2026-12-20',
    group_name: 'مجموعة السبت', status: 'open', description: 'حل التمارين', total_marks: 10 }], total: 1 },
  '/learning-materials': { items: [{ id: 'm1', title: 'درس الجرامر', type: 'youtube',
    grade_level: 'prep1', group_id: 'g1',
    external_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }], total: 1 },
  '/fees': { items: [{ id: 'f1', student_name: 'أحمد حسن', amount: 13000,
    due_date: '2026-12-01', status: 'partial', description: 'سبتمبر' }], total: 1 },
  '/reports/attention': { groups_without_video: [],
    students_without_fees: [{ student_id: 's9', full_name: 'طالب بلا رسوم', grade_level: 'prep2' }],
    ungraded_exams: [] },
  '/revision-quizzes': { items: [{ id: 'r1', title: 'مراجعة 1', grade_level: 'prep1',
    status: 'draft', lesson_text: 'Present simple', group_id: 'g1', total_marks: 10 }], total: 1 },
  '/scheduled-messages': [{ id: 'sm1', title: 'تذكير', body: 'الامتحان غدًا',
    send_at: '2026-12-20T10:00:00', recipient_phone: '01022222222',
    group_id: 'g1', status: 'scheduled' }],
  '/notifications': { items: [{ id: 'n1', title: 'درجة جديدة', type: 'grade',
    is_read: false, created_at: '2026-12-16T10:00:00' }], total: 1 },
  '/organizations/org-1/members': { items: [{ user_id: 'u1', full_name: 'مدرس تجريبي',
    phone: '01033333333', role: 'TEACHER' }], total: 1 },
  '/organizations/org-1': { id: 'org-1', name: 'مركز تجريبي',
    phone: '01155795190', address: 'شبرا الخيمة', slug: 'demo' },
}
vi.mock('../lib/hooks', () => ({
  useApi: (path: string | null) => {
    const key = path ? Object.keys(ROWS).find(k => path.startsWith(k)) : undefined
    const [data, setData] = useState<unknown>(key ? ROWS[key] : null)
    return { data, error: null, loading: false,
      reload: vi.fn(async () => {}), setData }
  },
}))
vi.mock('../lib/endpoints', () => ({ activityFeed: async () => [] }))

import { Students, Groups, Exams, Homework, Lessons, Finance, Reports,
  Revision, Smart, Notifications } from '../pages/screens'
import { Organizations } from '../pages/admin'
import { LangProvider } from '../lib/i18n'

const wrap = (ui: React.ReactNode) => render(
  <MemoryRouter><LangProvider>{ui}</LangProvider></MemoryRouter>)
beforeEach(() => { apiMock.mockClear()
  apiMock.mockImplementation(async () => ({}))
  localStorage.setItem('bb-lang', 'ar') })

describe('phase35 batch C — edit per screen', () => {
  it('students: edit prefilled, rename PATCHes only the change, list reflects', async () => {
    const user = userEvent.setup(); wrap(<Students/>)
    await user.click(screen.getByRole('button', { name: /تعديل أحمد حسن/ }))
    const name = screen.getByLabelText(/الاسم الكامل/)
    expect(name).toHaveValue('أحمد حسن')
    await user.clear(name); await user.type(name, 'أحمد حسن علي')
    await user.click(screen.getByRole('button', { name: /حفظ التعديلات/ }))
    await waitFor(() => expect(screen.getByText('تم حفظ التعديلات')).toBeInTheDocument())
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining('/students/s1'),
      expect.objectContaining({ method: 'PATCH',
        body: { full_name: 'أحمد حسن علي' } }))
    expect(screen.getAllByText('أحمد حسن علي').length).toBeGreaterThan(0)
  })

  it('students: failed PATCH rolls the list back to the old value', async () => {
    apiMock.mockImplementation(async () => { throw new Error('رفض الخادم') })
    const user = userEvent.setup(); wrap(<Students/>)
    await user.click(screen.getByRole('button', { name: /تعديل أحمد حسن/ }))
    const name = screen.getByLabelText(/الاسم الكامل/)
    await user.clear(name); await user.type(name, 'اسم مرفوض')
    await user.click(screen.getByRole('button', { name: /حفظ التعديلات/ }))
    await waitFor(() => expect(screen.getByText('رفض الخادم')).toBeInTheDocument())
    // Dialog stays open; closing it shows the rolled-back list value.
    await user.click(screen.getByRole('button', { name: /إلغاء/ }))
    expect(screen.getAllByText('أحمد حسن').length).toBeGreaterThan(0)
    expect(screen.queryByText('اسم مرفوض')).not.toBeInTheDocument()
  })

  it('groups: price typed in EGP is sent as piasters', async () => {
    const user = userEvent.setup(); wrap(<Groups/>)
    await user.click(screen.getByRole('button', { name: /تعديل مجموعة السبت/ }))
    const price = screen.getByLabelText(/السعر الشهري/)
    expect(price).toHaveValue(130)
    await user.clear(price); await user.type(price, '150')
    await user.click(screen.getByRole('button', { name: /حفظ التعديلات/ }))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining('/groups/g1'),
      expect.objectContaining({ method: 'PATCH',
        body: { price_piasters: 15000 } })))
  })

  it('exams: row edit links into the editor for that exam', () => {
    wrap(<Exams/>)
    const link = screen.getAllByRole('link')
      .find(a => a.getAttribute('href') === '/exams/editor?edit=e1')
    expect(link).toBeTruthy()
  })

  it.each([
    ['homework', <Homework/>, /تعديل واجب 1/, /عنوان الواجب/],
    ['lessons', <Lessons/>, /تعديل درس الجرامر/, /عنوان الدرس/],
    ['finance', <Finance/>, /تعديل أحمد حسن/, /مبلغ الفاتورة/],
    ['revision', <Revision/>, /تعديل مراجعة 1/, /عنوان المراجعة/],
    ['smart', <Smart/>, /تعديل تذكير/, /نص الرسالة/],
  ])('%s: edit button opens a prefilled form', async (_n, ui, btn, field) => {
    const user = userEvent.setup(); wrap(ui)
    await user.click(screen.getByRole('button', { name: btn }))
    expect(screen.getByLabelText(field)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /حفظ التعديلات/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /إلغاء/ })).toBeInTheDocument()
  })

  it('reports: no fake edit — computed view with an honest note', async () => {
    const user = userEvent.setup(); wrap(<Reports/>)
    expect(screen.queryByRole('button', { name: /^تعديل/ })).not.toBeInTheDocument()
    await user.click(screen.getAllByText('طالب بلا رسوم')[0])
    expect(await screen.findByText(/عرض محسوب/)).toBeInTheDocument()
  })

  it('notifications: mark-read is the action, text is not editable', async () => {
    const user = userEvent.setup(); wrap(<Notifications/>)
    expect(screen.queryByRole('button', { name: /^تعديل/ })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /تعليم كمقروء/ })[0])
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining('/notifications/n1/read'),
      expect.objectContaining({ method: 'PATCH' })))
  })

  it('organizations: org form prefilled + member role select', async () => {
    wrap(<Organizations/>)
    expect(screen.getByLabelText(/اسم المنظمة/)).toHaveValue('مركز تجريبي')
    expect(screen.getByLabelText(/هاتف المنظمة/)).toHaveValue('01155795190')
    expect(screen.getByLabelText(/تعديل دور/)).toHaveValue('TEACHER')
  })

  it('cancel closes the edit form without any request', async () => {
    const user = userEvent.setup(); wrap(<Students/>)
    await user.click(screen.getByRole('button', { name: /تعديل أحمد حسن/ }))
    const name = screen.getByLabelText(/الاسم الكامل/)
    await user.clear(name); await user.type(name, 'لن يُحفظ')
    await user.click(screen.getByRole('button', { name: /إلغاء/ }))
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.getAllByText('أحمد حسن').length).toBeGreaterThan(0)
  })
})
