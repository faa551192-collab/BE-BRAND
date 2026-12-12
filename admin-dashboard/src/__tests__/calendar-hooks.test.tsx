/** I3 slice: Calendar delegations/members hooks + create invalidation. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor, act } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { api } from '../lib/api'
import {
  useCreateDelegation,
  useDelegations,
  useOrgMembers,
} from '../lib/queries'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

describe('calendar delegations hooks (I3)', () => {
  beforeEach(() => apiMock.mockReset())

  it('delegations + members load independently; non-array delegations degrade to []', async () => {
    apiMock.mockImplementation(async (path: string) => { path = path ?? ''; if (!path) return {}
      if (path.startsWith('/smart/delegations')) return { nope: true }
      if (path.includes('/members'))
        return { items: [{ user_id: 'u1', full_name: 'أستاذ', role: 'TEACHER' }] }
      throw new Error(`unexpected ${path}`)
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const d = renderHook(() => useDelegations('org1'), { wrapper: wrapper(client) })
    const m = renderHook(() => useOrgMembers('org1'), { wrapper: wrapper(client) })
    await waitFor(() => expect(d.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(m.result.current.isSuccess).toBe(true))
    expect(d.result.current.data).toEqual([])
    expect(m.result.current.data).toHaveLength(1)
  })

  it('creating a delegation invalidates the calendar family (list refetches)', async () => {
    let delegationCalls = 0
    apiMock.mockImplementation(async (path: string, opts?: { method?: string }) => { path = path ?? ''; if (!path) return {}
      if (path.startsWith('/smart/delegations') && opts?.method === 'POST')
        return { id: 'd1' }
      if (path.startsWith('/smart/delegations')) {
        delegationCalls += 1
        return delegationCalls === 1
          ? []
          : [
              {
                id: 'd1',
                group_name: 'مجموعة أ',
                substitute_name: 'أستاذ',
                starts_at: '2026-12-13T10:00:00Z',
                ends_at: '2026-12-13T12:00:00Z',
                active: true,
              },
            ]
      }
      throw new Error(`unexpected ${path}`)
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const list = renderHook(() => useDelegations('org1'), { wrapper: wrapper(client) })
    const create = renderHook(() => useCreateDelegation('org1'), {
      wrapper: wrapper(client),
    })
    await waitFor(() => expect(list.result.current.data).toEqual([]))
    await act(async () => {
      await create.result.current.mutateAsync({
        group_id: 'g1',
        substitute_user_id: 'u1',
        starts_at: '2026-12-13T10:00:00.000Z',
        ends_at: '2026-12-13T12:00:00.000Z',
      })
    })
    await waitFor(() => expect(list.result.current.data).toHaveLength(1))
    expect(delegationCalls).toBe(2)
  })
})
