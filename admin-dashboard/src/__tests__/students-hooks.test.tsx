/**
 * Group A internals wave: Students/Groups/Attendance/TeacherHome hooks
 * (lib/queries-students.ts). Pins:
 *  - per-section independence (one failing endpoint never blanks others)
 *  - mutations hit the exact endpoints the pages used before, and
 *    invalidate the shared key families from lib/queries.ts
 *    (['students', org], ['groups', org], ['exams', org],
 *    ['dashboard', org, 'hub']) plus ['teacher-hub', org] /
 *    ['attendance', org]
 *  - the attendance marks merge (regression: returning to the record
 *    tab used to reset every mark to "present")
 *  - zero manual api() calls left in the four pages (source guard)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import {
  attendanceMarksFor,
  useAttendanceRecords,
  useBulkStudents,
  useCorrectAttendance,
  useCreateGroup,
  useCreateStudent,
  useEnrollStudent,
  useGroupsPicker,
  useLatestExams,
  useRecordAttendance,
  useTeacherHubPage,
} from '../lib/queries-students'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn(), uploadWithProgress: vi.fn() }
})
vi.mock('../lib/teacherHub', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/teacherHub')>()
  return { ...orig, getHub: vi.fn(), duplicateGroup: vi.fn(), duplicateExam: vi.fn() }
})
vi.mock('../lib/phase19', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/phase19')>()
  return { ...orig, scanAttendance: vi.fn() }
})

import { getHub } from '../lib/teacherHub'

const apiMock = vi.mocked(api)
const hubMock = vi.mocked(getHub)
const ORG = 'org-1'

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}
const client = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

beforeEach(() => {
  apiMock.mockReset()
  hubMock.mockReset()
})

describe('per-section independence', () => {
  it('groups picker failure does not poison attendance records', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/groups')) throw new Error('boom')
      if (path.startsWith('/attendance'))
        return { items: [], total: 0, page: 1, per_page: 20 }
      throw new Error(`unexpected ${path}`)
    })
    const c = client()
    const g = renderHook(() => useGroupsPicker(ORG), { wrapper: wrapper(c) })
    const r = renderHook(
      () => useAttendanceRecords(ORG, { group_id: 'g1', page: 1 }, true),
      { wrapper: wrapper(c) },
    )
    await waitFor(() => expect(g.result.current.isError).toBe(true))
    await waitFor(() => expect(r.result.current.isSuccess).toBe(true))
  })

  it('teacher hub error surfaces (not swallowed to null) while exams load', async () => {
    hubMock.mockRejectedValue(new Error('hub down'))
    apiMock.mockResolvedValue({ items: [], total: 3, page: 1, per_page: 5 })
    const c = client()
    const h = renderHook(() => useTeacherHubPage(ORG), { wrapper: wrapper(c) })
    const e = renderHook(() => useLatestExams(ORG), { wrapper: wrapper(c) })
    await waitFor(() => expect(h.result.current.isError).toBe(true))
    await waitFor(() => expect(e.result.current.isSuccess).toBe(true))
    expect(e.result.current.data?.total).toBe(3)
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining('/exams?organization_id=org-1&per_page=5'),
    )
  })

  it('disabled attendance query does not fetch (other tab active)', async () => {
    apiMock.mockResolvedValue({ items: [], total: 0, page: 1, per_page: 20 })
    const c = client()
    renderHook(() => useAttendanceRecords(ORG, { page: 1 }, false), {
      wrapper: wrapper(c),
    })
    await act(async () => {})
    expect(apiMock).not.toHaveBeenCalled()
  })
})

describe('mutations: endpoints + invalidation', () => {
  it('create student POSTs payload and invalidates students + hub families', async () => {
    apiMock.mockResolvedValue({ id: 's1' })
    const c = client()
    c.setQueryData(['students', ORG, { page: 1 }], { items: [], total: 0 })
    c.setQueryData(['teacher-hub', ORG], { today_sessions: [] })
    c.setQueryData(['dashboard', ORG, 'hub'], { today_sessions: [] })
    const m = renderHook(() => useCreateStudent(ORG), { wrapper: wrapper(c) })
    await act(async () => {
      await m.result.current.mutateAsync({
        full_name: 'طالب',
        code: null,
        grade_level: 'prep1',
        phone: null,
        parent_phone: null,
        notes: null,
        branch_id: null,
      })
    })
    expect(apiMock).toHaveBeenCalledWith('/students?organization_id=org-1', {
      method: 'POST',
      body: expect.objectContaining({ full_name: 'طالب', grade_level: 'prep1' }),
    })
    expect(c.getQueryState(['students', ORG, { page: 1 }])?.isInvalidated).toBe(true)
    expect(c.getQueryState(['teacher-hub', ORG])?.isInvalidated).toBe(true)
    expect(c.getQueryState(['dashboard', ORG, 'hub'])?.isInvalidated).toBe(true)
  })

  it('bulk move POSTs /students/bulk and invalidates groups too', async () => {
    apiMock.mockResolvedValue({ moved: ['s1'], skipped: [] })
    const c = client()
    c.setQueryData(['groups', ORG, 'picker'], [])
    const m = renderHook(() => useBulkStudents(ORG), { wrapper: wrapper(c) })
    let result: { moved?: string[] } | undefined
    await act(async () => {
      result = await m.result.current.mutateAsync({
        student_ids: ['s1'],
        action: 'move_group',
        group_id: 'g9',
      })
    })
    expect(result?.moved).toEqual(['s1'])
    expect(apiMock).toHaveBeenCalledWith('/students/bulk?organization_id=org-1', {
      method: 'POST',
      body: { student_ids: ['s1'], action: 'move_group', group_id: 'g9' },
    })
    expect(c.getQueryState(['groups', ORG, 'picker'])?.isInvalidated).toBe(true)
  })

  it('create group + enroll hit group endpoints and invalidate groups', async () => {
    apiMock.mockResolvedValue({ id: 'g1' })
    const c = client()
    c.setQueryData(['groups', ORG, 'list', { page: 1 }], { items: [], total: 0 })
    const create = renderHook(() => useCreateGroup(ORG), { wrapper: wrapper(c) })
    await act(async () => {
      await create.result.current.mutateAsync({
        name: 'مجموعة أ',
        grade_level: 'prep1',
        schedule_note: null,
        branch_id: null,
        schedules: [],
        price_piasters: 13000,
        capacity: null,
      })
    })
    expect(apiMock).toHaveBeenCalledWith('/groups?organization_id=org-1', {
      method: 'POST',
      body: expect.objectContaining({ name: 'مجموعة أ', price_piasters: 13000 }),
    })
    const enroll = renderHook(() => useEnrollStudent(ORG), { wrapper: wrapper(c) })
    await act(async () => {
      await enroll.result.current.mutateAsync({ groupId: 'g1', studentId: 's1' })
    })
    expect(apiMock).toHaveBeenCalledWith(
      '/groups/g1/enrollments?organization_id=org-1',
      { method: 'POST', body: { student_id: 's1' } },
    )
    expect(
      c.getQueryState(['groups', ORG, 'list', { page: 1 }])?.isInvalidated,
    ).toBe(true)
  })

  it('record + correct attendance invalidate attendance and hub', async () => {
    apiMock.mockResolvedValue([])
    const c = client()
    c.setQueryData(['attendance', ORG, 'records', { page: 1 }], { items: [] })
    c.setQueryData(['teacher-hub', ORG], {})
    const rec = renderHook(() => useRecordAttendance(ORG), { wrapper: wrapper(c) })
    await act(async () => {
      await rec.result.current.mutateAsync({
        group_id: 'g1',
        session_date: '2026-12-12',
        records: [{ student_id: 's1', status: 'absent' }],
      })
    })
    expect(apiMock).toHaveBeenCalledWith('/attendance?organization_id=org-1', {
      method: 'POST',
      body: {
        group_id: 'g1',
        session_date: '2026-12-12',
        records: [{ student_id: 's1', status: 'absent' }],
      },
    })
    const fix = renderHook(() => useCorrectAttendance(ORG), {
      wrapper: wrapper(c),
    })
    await act(async () => {
      await fix.result.current.mutateAsync({ recordId: 'r1', status: 'late' })
    })
    expect(apiMock).toHaveBeenCalledWith('/attendance/r1?organization_id=org-1', {
      method: 'PATCH',
      body: { status: 'late' },
    })
    expect(
      c.getQueryState(['attendance', ORG, 'records', { page: 1 }])?.isInvalidated,
    ).toBe(true)
    expect(c.getQueryState(['teacher-hub', ORG])?.isInvalidated).toBe(true)
  })
})

describe('attendance marks merge (regression)', () => {
  const roster = [
    { student_id: 's1' },
    { student_id: 's2' },
  ] as { student_id: string }[]

  it('keeps teacher marks when the roster refetches, defaults new students', () => {
    const prev = { s1: 'absent' as const }
    expect(attendanceMarksFor(prev, roster, false)).toEqual({
      s1: 'absent',
      s2: 'present',
    })
  })

  it('resets to present when the group changed', () => {
    const prev = { s1: 'absent' as const, s2: 'late' as const }
    expect(attendanceMarksFor(prev, roster, true)).toEqual({
      s1: 'present',
      s2: 'present',
    })
  })
})

describe('source guards for the four pages', () => {
  const raw = import.meta.glob(
    [
      '../pages/Students.tsx',
      '../pages/Groups.tsx',
      '../pages/Attendance.tsx',
      '../pages/TeacherHome.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>

  it('zero manual api() calls and no lib/api import in pages', () => {
    expect(Object.keys(raw)).toHaveLength(4)
    for (const [path, src] of Object.entries(raw)) {
      expect(src, path).not.toMatch(/\bapi\s*[<(]/)
      expect(src, path).not.toContain("from '../lib/api'")
    }
  })

  it('money/percent go through lib/format, not formatEgp or glued %', () => {
    for (const [path, src] of Object.entries(raw)) {
      expect(src, path).not.toContain('formatEgp')
      expect(src, path).not.toMatch(/\}\s*%/)
      expect(src, path).not.toMatch(/\/ 100|\* 100/)
    }
  })
})
