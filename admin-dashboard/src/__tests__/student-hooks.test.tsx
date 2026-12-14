/**
 * Group D internals: student/parent/public hooks — failures surface
 * as query errors (never silent empty/0), 404 semantics, cache
 * patching, and the zero-manual-api() gate for the slice's
 * pages/components.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../lib/api'
import { queryClient } from '../lib/queryClient'
import {
  studentKeys,
  useChildHomework,
  useLoginIdentity,
  useMarkNotificationRead,
  useMyChildren,
  useMyHomework,
  useMyLeaderboard,
  useMyStudent,
  useOrganization,
  usePublicInvite,
  useSubmitHomework,
  useUnreadCount,
  useWatchLesson,
} from '../lib/queries-student'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, per_page: 20 })

beforeEach(() => {
  apiMock.mockReset()
  queryClient.clear()
  queryClient.setDefaultOptions({
    queries: { retry: false, staleTime: 30_000, gcTime: 5 * 60_000 },
  })
})

describe('student home hooks', () => {
  it('me/student 404 surfaces as error (not-linked), never swallowed', async () => {
    apiMock.mockRejectedValue(new ApiError(404, 'not_found', 'not found'))
    const { result } = renderHook(() => useMyStudent('org1'))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBeInstanceOf(ApiError)
    expect((result.current.error as ApiError).status).toBe(404)
    // retry:false — exactly one call for the meaningful 404.
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('homework section degrades to empty, submissions keyed by homework', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/homework?'))
        return page([{ id: 'h1' }, { id: 'h2' }])
      if (path.includes('/homework/h1/submissions'))
        return page([{ id: 's1', student_id: 'me' }])
      if (path.includes('/homework/h2/submissions'))
        throw new Error('boom')
      throw new Error(`unexpected ${path}`)
    })
    const { result } = renderHook(() => useMyHomework('org1'))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.homework).toHaveLength(2)
    expect(result.current.data?.submissions.h1.id).toBe('s1')
    expect(result.current.data?.submissions.h2).toBeUndefined()
  })

  it('homework list failure surfaces as error, never a silent empty section', async () => {
    apiMock.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useMyHomework('org1'))
    await waitFor(() => expect(result.current.isError).toBe(true))
    // StudentHome renders ErrorBox+retry on isError; data must not
    // masquerade as "no homework".
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBeInstanceOf(Error)
    expect((result.current.error as Error).message).toBe('down')
  })

  it('hidden leaderboard (403) degrades to null', async () => {
    apiMock.mockRejectedValue(new ApiError(403, 'forbidden', 'hidden'))
    const { result } = renderHook(() => useMyLeaderboard('org1'))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it('submit homework patches the cached section in place', async () => {
    queryClient.setQueryData(
      [...studentKeys.studentHome('org1'), 'homework', null],
      { homework: [{ id: 'h1' }], submissions: {} },
    )
    apiMock.mockResolvedValue({ id: 's9', student_id: 'me', status: 'submitted' })
    const { result } = renderHook(() => useSubmitHomework('org1'))
    await act(async () => {
      await result.current.mutateAsync({ homeworkId: 'h1', content: 'answer' })
    })
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining('/homework/h1/submissions'),
      { method: 'POST', body: { content: 'answer' } },
    )
    const cached = queryClient.getQueryData<{
      submissions: Record<string, { id: string }>
    }>([...studentKeys.studentHome('org1'), 'homework', null])
    expect(cached?.submissions.h1.id).toBe('s9')
  })

  it('organization failure degrades to null (page still renders)', async () => {
    apiMock.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useOrganization('org1'))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
  })
})

describe('parent hooks (linked children only)', () => {
  it('children come from /me/children scoped to the org', async () => {
    apiMock.mockResolvedValue([{ id: 'kid1', full_name: 'أحمد' }])
    const { result } = renderHook(() => useMyChildren('org1'))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(apiMock).toHaveBeenCalledWith(
      '/me/children?organization_id=org1',
    )
    expect(result.current.data).toHaveLength(1)
  })

  it('child homework is lazy: no fetch until the card expands', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/homework?')) return page([{ id: 'h1' }])
      if (path.includes('/submissions'))
        return page([
          { id: 's1', student_id: 'other-kid' },
          { id: 's2', student_id: 'kid1' },
        ])
      throw new Error(`unexpected ${path}`)
    })
    const closed = renderHook(() => useChildHomework('org1', 'kid1', false))
    expect(closed.result.current.fetchStatus).toBe('idle')
    expect(apiMock).not.toHaveBeenCalled()
    const open = renderHook(() => useChildHomework('org1', 'kid1', true))
    await waitFor(() => expect(open.result.current.isSuccess).toBe(true))
    // Only THIS child's submission row is picked.
    expect(open.result.current.data?.[0].sub?.id).toBe('s2')
  })
})

describe('watch lesson hook', () => {
  it('upload lesson fetches signed URL; watermark falls back to account name', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/learning-materials/m1/watch?'))
        return { watch_url: '/stream/tok' }
      if (path.startsWith('/learning-materials/m1?'))
        return { id: 'm1', title: 'درس', source_type: 'upload' }
      if (path.startsWith('/learning-materials?')) return page([{ id: 'm1' }])
      if (path.startsWith('/me/student')) throw new ApiError(404, 'not_found', 'no')
      throw new Error(`unexpected ${path}`)
    })
    const { result } = renderHook(() =>
      useWatchLesson('org1', 'm1', 'أستاذ مصطفى'),
    )
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.watchUrl).toContain('/stream/tok')
    expect(result.current.data?.studentName).toBe('أستاذ مصطفى')
  })
})

describe('notifications bell hooks', () => {
  it('unread count failure surfaces as error (no fake 0), mark-read invalidates both families', async () => {
    apiMock.mockRejectedValue(new Error('down'))
    const count = renderHook(() => useUnreadCount('org1'))
    await waitFor(() => expect(count.result.current.isError).toBe(true))
    expect(count.result.current.data).toBeUndefined()
    expect(count.result.current.error).toBeInstanceOf(Error)

    apiMock.mockReset()
    apiMock.mockResolvedValue(undefined)
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const mark = renderHook(() => useMarkNotificationRead('org1'))
    await act(async () => {
      await mark.result.current.mutateAsync('n1')
    })
    expect(apiMock).toHaveBeenCalledWith(
      '/notifications/n1/read?organization_id=org1',
      { method: 'PATCH' },
    )
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))
    expect(keys).toContain(JSON.stringify(['notifications', 'org1']))
    expect(keys).toContain(JSON.stringify(['notifications-bell', 'org1']))
    spy.mockRestore()
  })
})

describe('public hooks', () => {
  it('login identity failure degrades to neutral (null), never wrong identity', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    )
    const { result } = renderHook(() => useLoginIdentity('some-org'))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
    vi.unstubAllGlobals()
  })

  it('invite 410 surfaces for the gone state, no retry', async () => {
    apiMock.mockRejectedValue(new ApiError(410, 'gone', 'gone'))
    const { result } = renderHook(() => usePublicInvite('tok'))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as ApiError).status).toBe(410)
    expect(apiMock).toHaveBeenCalledTimes(1)
  })
})

describe('zero manual api() gate (group D slice)', () => {
  const sources = import.meta.glob(
    [
      '../pages/StudentHome.tsx',
      '../pages/ParentHome.tsx',
      '../pages/Revision.tsx',
      '../pages/SmartTools.tsx',
      '../pages/WatchLesson.tsx',
      '../pages/Notifications.tsx',
      '../pages/Profile.tsx',
      '../pages/Login.tsx',
      '../pages/InviteRegister.tsx',
      '../pages/OrgLanding.tsx',
      '../components/Layout.tsx',
      '../components/ChangePasswordForm.tsx',
      '../components/GapQuickWins.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>

  it('no page/component calls api() or a raw fetcher helper directly', () => {
    expect(Object.keys(sources)).toHaveLength(13)
    for (const [file, src] of Object.entries(sources)) {
      const code = src
        .split('\n')
        .filter((line: string) => !line.trim().startsWith('*'))
        .join('\n')
      expect(code, file).not.toMatch(/\bapi\s*[<(]/)
      expect(code, file).not.toMatch(
        /\b(fetchPublicOrg|fetchLoginIdentity|getStudentFile|fetchCalendar|listDrafts|listSpeakingTasks|getLeaderboard|previewContacts|importContacts|downloadOrgExport)\s*\(/,
      )
    }
  })
})
