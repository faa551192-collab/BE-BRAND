/**
 * Gap wave FINAL: promised-but-missing UI quick wins now call their
 * real endpoints — guardian linking, student-account linking,
 * platform announcements banner, notification preferences,
 * super-admin support grant/revoke (+ attendance correction source
 * guard; the page itself needs full auth scaffolding).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  AnnouncementsBanner,
  NotificationPreferencesCard,
  StudentLinksPanel,
  SupportGrantPanel,
} from '../components/GapQuickWins'
import { LanguageProvider } from '../lib/i18n'

interface Call {
  url: string
  method: string
  body: unknown
}

const calls: Call[] = []

function json(body: unknown, status = 200) {
  return {
    ok: status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

function mockFetch(
  handler: (url: string, method: string, body: unknown) => unknown,
) {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ url: String(url), method, body })
      const out = handler(String(url), method, body)
      return out ?? json({ error: { code: 'not_found', message: 'no' } }, 404)
    }),
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const wrap = (ui: React.ReactNode) =>
  render(<LanguageProvider>{ui}</LanguageProvider>)

describe('StudentLinksPanel (guardians + student-link)', () => {
  it('links a guardian and a student account via POST', async () => {
    let guardians: unknown[] = []
    let link: unknown = null
    mockFetch((url, method) => {
      if (url.includes('/guardians') && method === 'GET') return json(guardians)
      if (url.includes('/guardians') && method === 'POST') {
        guardians = [
          {
            student_id: 's1',
            parent_user_id: 'p1',
            parent_email: 'p@x.eg',
            parent_full_name: 'أم أحمد',
          },
        ]
        return json(guardians[0], 201)
      }
      if (url.includes('/student-link') && method === 'GET')
        return link ? json(link) : json({ error: { message: 'none' } }, 404)
      if (url.includes('/student-link') && method === 'POST') {
        link = {
          student_id: 's1',
          user_id: 'u1',
          user_email: 'st@x.eg',
          user_full_name: 'أحمد',
        }
        return json(link, 201)
      }
      if (url.includes('/members'))
        return json({
          items: [
            { user_id: 'p1', email: 'p@x.eg', full_name: 'أم أحمد', role: 'PARENT', joined_at: null },
            { user_id: 'u1', email: 'st@x.eg', full_name: 'أحمد', role: 'STUDENT', joined_at: null },
          ],
          total: 2,
          page: 1,
          per_page: 100,
        })
      return undefined
    })
    wrap(<StudentLinksPanel orgId="org1" studentId="s1" />)

    const parentSelect = await screen.findByLabelText(/اختر حساب ولي الأمر/)
    fireEvent.change(parentSelect, { target: { value: 'p1' } })
    fireEvent.click(screen.getByRole('button', { name: 'اربط ولي أمر' }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url.includes('/students/s1/guardians') &&
            (c.body as { parent_user_id: string }).parent_user_id === 'p1',
        ),
      ).toBe(true),
    )
    expect(await screen.findByText('أم أحمد')).toBeInTheDocument()

    const studentSelect = await screen.findByLabelText(/اختر حساب الطالب/)
    fireEvent.change(studentSelect, { target: { value: 'u1' } })
    fireEvent.click(screen.getByRole('button', { name: 'اربط حساب الطالب' }))
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url.includes('/students/s1/student-link') &&
            (c.body as { user_id: string }).user_id === 'u1',
        ),
      ).toBe(true),
    )
  })

  it('unlinks a guardian only after ConfirmDialog', async () => {
    mockFetch((url, method) => {
      if (url.includes('/guardians') && method === 'GET')
        return json([
          {
            student_id: 's1',
            parent_user_id: 'p1',
            parent_email: 'p@x.eg',
            parent_full_name: 'أم أحمد',
          },
        ])
      if (url.includes('/guardians/p1') && method === 'DELETE')
        return json({ status: 'ok' })
      if (url.includes('/members'))
        return json({ items: [], total: 0, page: 1, per_page: 100 })
      return undefined
    })
    wrap(<StudentLinksPanel orgId="org1" studentId="s1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'فك الربط' }))
    // ConfirmDialog confirm button (last فك الربط in DOM)
    const buttons = await screen.findAllByRole('button', { name: 'فك الربط' })
    fireEvent.click(buttons[buttons.length - 1])
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === 'DELETE' && c.url.includes('/guardians/p1'),
        ),
      ).toBe(true),
    )
  })
})

describe('AnnouncementsBanner', () => {
  it('shows active announcements and dismisses them', async () => {
    mockFetch((url) => {
      if (url.includes('/announcements/active'))
        return json([
          { id: 'a1', title: 'صيانة', body: 'السبت', is_active: true },
          { id: 'a2', title: 'قديم', body: 'x', is_active: false },
        ])
      return undefined
    })
    wrap(<AnnouncementsBanner />)
    expect(await screen.findByText('صيانة')).toBeInTheDocument()
    expect(screen.queryByText('قديم')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'إخفاء الإعلان' }))
    await waitFor(() =>
      expect(screen.queryByText('صيانة')).not.toBeInTheDocument(),
    )
  })
})

describe('NotificationPreferencesCard', () => {
  it('loads opt-out default and PUTs the opt-in', async () => {
    mockFetch((url, method) => {
      if (url.includes('/me/notification-preferences') && method === 'GET')
        return json({ organization_id: 'org1', channel: 'whatsapp', opted_in: false })
      if (url.includes('/me/notification-preferences') && method === 'PUT')
        return json({ organization_id: 'org1', channel: 'whatsapp', opted_in: true })
      return undefined
    })
    wrap(<NotificationPreferencesCard orgId="org1" />)
    const box = await screen.findByRole('checkbox')
    await waitFor(() => expect(box).not.toBeDisabled())
    expect(box).not.toBeChecked()
    fireEvent.click(box)
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PUT' &&
            (c.body as { opted_in: boolean }).opted_in === true,
        ),
      ).toBe(true),
    )
    await waitFor(() => expect(box).toBeChecked())
  })
})

describe('SupportGrantPanel', () => {
  it('grants support access after confirmation', async () => {
    mockFetch((url, method) => {
      if (url.includes('/auth/support/status'))
        return json({ organization_id: 'org1', support_active: false, granted_by: null, ends_at: null })
      if (url.includes('/auth/support/grant') && method === 'POST')
        return json({ organization_id: 'org1', granted_by: 'sa', starts_at: 'x', ends_at: 'y' }, 201)
      return undefined
    })
    wrap(
      <SupportGrantPanel
        organizations={[{ organization_id: 'org1', name: 'منظمة أ' }]}
      />,
    )
    fireEvent.change(screen.getByLabelText('منظمة دخول الدعم'), {
      target: { value: 'org1' },
    })
    fireEvent.change(screen.getByLabelText('سبب الدخول'), {
      target: { value: 'فحص مشكلة' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'منح دخول الدعم' }))
    const confirms = await screen.findAllByRole('button', {
      name: 'منح دخول الدعم',
    })
    fireEvent.click(confirms[confirms.length - 1])
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url.includes('/auth/support/grant') &&
            (c.body as { duration_minutes: number }).duration_minutes === 60,
        ),
      ).toBe(true),
    )
  })
})

describe('attendance correction wiring (source guard)', () => {
  it('Attendance page PATCHes /attendance/{id} via ConfirmDialog', async () => {
    // Group A internals: the PATCH moved into the useCorrectAttendance
    // mutation (lib/queries-students); the page keeps ConfirmDialog.
    const src = (await import('../pages/Attendance.tsx?raw')).default as string
    const hooks = (await import('../lib/queries-students.ts?raw'))
      .default as string
    expect(hooks).toContain('/attendance/${recordId}')
    expect(hooks).toContain("method: 'PATCH'")
    expect(src).toContain('useCorrectAttendance')
    expect(src).toContain('ConfirmDialog')
    expect(src).toContain('attendanceCorrectBtn')
  })
})
