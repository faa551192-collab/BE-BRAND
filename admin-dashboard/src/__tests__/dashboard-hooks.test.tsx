/** Dashboard slice: per-resource hooks — one failing section never blanks the rest. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { api } from '../lib/api'
import {
  useAttentionItems,
  useDashboardArrears,
  useDashboardStudents,
  useTeacherHub,
  useWeeklyTrend,
} from '../lib/queries'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn() }
})
vi.mock('../lib/teacherHub', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/teacherHub')>()
  return { ...orig, getHub: vi.fn() }
})

import { getHub } from '../lib/teacherHub'

const apiMock = vi.mocked(api)
const hubMock = vi.mocked(getHub)

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } })

describe('dashboard per-resource hooks', () => {
  beforeEach(() => {
    apiMock.mockReset()
    hubMock.mockReset()
  })

  it('students error does not poison arrears/trend sections', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/students')) throw new Error('boom')
      if (path.startsWith('/finance/arrears'))
        return { total: 1, total_outstanding: 20000, items: [] }
      if (path.startsWith('/reports/weekly-trend'))
        return { weeks: [], top_students: [] }
      throw new Error(`unexpected ${path}`)
    })
    const c = client()
    const s = renderHook(() => useDashboardStudents('org1'), { wrapper: wrapper(c) })
    const a = renderHook(() => useDashboardArrears('org1'), { wrapper: wrapper(c) })
    const w = renderHook(() => useWeeklyTrend('org1'), { wrapper: wrapper(c) })
    await waitFor(() => expect(s.result.current.isError).toBe(true))
    await waitFor(() => expect(a.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(w.result.current.isSuccess).toBe(true))
    expect(a.result.current.data?.total_outstanding).toBe(20000)
  })

  it('403-style failures on optional sections degrade to null, malformed payloads too', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/finance/arrears')) throw new Error('403')
      if (path.startsWith('/reports/attention')) return { nope: true }
      throw new Error(`unexpected ${path}`)
    })
    hubMock.mockRejectedValue(new Error('403'))
    const c = client()
    const a = renderHook(() => useDashboardArrears('org1'), { wrapper: wrapper(c) })
    const at = renderHook(() => useAttentionItems('org1'), { wrapper: wrapper(c) })
    const h = renderHook(() => useTeacherHub('org1'), { wrapper: wrapper(c) })
    await waitFor(() => expect(a.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(at.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(h.result.current.isSuccess).toBe(true))
    expect(a.result.current.data).toBeNull()
    expect(at.result.current.data).toBeNull()
    expect(h.result.current.data).toBeNull()
  })
})
