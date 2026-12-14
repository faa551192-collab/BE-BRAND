/**
 * Internals wave, group C (Organizations / Platform / Subscription /
 * Reports): per-section React Query hooks in lib/queries-admin.ts.
 * One failing section never blanks the others, platform queries stay
 * gated off for non-super-admins, mutations invalidate their keys,
 * and the four pages contain zero manual api() calls.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import {
  adminKeys,
  useAddMember,
  useIssueMemberResetLink,
  useOrgMembersPage,
  useOrgPricing,
  useOrgSubscription,
  useOrganization,
  usePlatformMoney,
  usePlatformStats,
  useReportPickers,
  useSaveOrgPricing,
  useStudentReport,
} from '../lib/queries-admin'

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
const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } })

describe('group C admin hooks', () => {
  beforeEach(() => apiMock.mockReset())

  it('members failure degrades to null and never blanks the org', async () => {
    apiMock.mockImplementation(async (path: string) => {
      path = path ?? ''
      if (!path) return {}
      if (path.includes('/members')) throw new Error('403')
      if (path.startsWith('/organizations/')) return { id: 'org1', name: 'مركز' }
      throw new Error(`unexpected ${path}`)
    })
    const c = makeClient()
    const org = renderHook(() => useOrganization('org1'), { wrapper: wrapper(c) })
    const members = renderHook(() => useOrgMembersPage('org1', 1), {
      wrapper: wrapper(c),
    })
    await waitFor(() => expect(org.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(members.result.current.isSuccess).toBe(true))
    expect(org.result.current.data?.name).toBe('مركز')
    expect(members.result.current.data).toBeNull()
  })

  it('pricing failure is its own error; subscription still loads', async () => {
    apiMock.mockImplementation(async (path: string) => {
      path = path ?? ''
      if (!path) return {}
      if (path.endsWith('/pricing')) throw new Error('403')
      if (path.endsWith('/subscription')) return { id: 'sub1', plan_name: 'Starter' }
      throw new Error(`unexpected ${path}`)
    })
    const c = makeClient()
    const sub = renderHook(() => useOrgSubscription('org1'), { wrapper: wrapper(c) })
    const pricing = renderHook(() => useOrgPricing('org1'), { wrapper: wrapper(c) })
    await waitFor(() => expect(sub.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(pricing.result.current.isError).toBe(true))
  })

  it('platform queries never fire when not super admin', async () => {
    apiMock.mockResolvedValue({})
    const c = makeClient()
    renderHook(() => usePlatformStats(false), { wrapper: wrapper(c) })
    renderHook(() => usePlatformMoney(false), { wrapper: wrapper(c) })
    await new Promise((r) => setTimeout(r, 20))
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('report pickers are role-gated: student fetches only own record', async () => {
    apiMock.mockImplementation(async (path: string) => {
      path = path ?? ''
      if (!path) return {}
      if (path.startsWith('/me/student')) return { id: 's1', full_name: 'طالب' }
      throw new Error(`unexpected ${path}`)
    })
    const c = makeClient()
    const pickers = renderHook(
      () => useReportPickers('org1', { isStudent: true, isParent: false }),
      { wrapper: wrapper(c) },
    )
    await waitFor(() => expect(pickers.result.current.students).toHaveLength(1))
    expect(pickers.result.current.groups).toEqual([])
    expect(apiMock.mock.calls.every(([p]) => String(p).startsWith('/me/student'))).toBe(
      true,
    )
  })

  it('student report stays disabled until a student is picked', async () => {
    apiMock.mockResolvedValue({})
    const c = makeClient()
    renderHook(() => useStudentReport('org1', '', true), { wrapper: wrapper(c) })
    await new Promise((r) => setTimeout(r, 20))
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('add-member mutation invalidates the members key', async () => {
    apiMock.mockResolvedValue({})
    const c = makeClient()
    const spy = vi.spyOn(c, 'invalidateQueries')
    const m = renderHook(() => useAddMember('org1'), { wrapper: wrapper(c) })
    await m.result.current.mutateAsync({
      phone: '01012345678',
      password: '12345678',
      role: 'TEACHER',
    })
    expect(apiMock).toHaveBeenCalledWith('/organizations/org1/members', {
      method: 'POST',
      body: { phone: '01012345678', password: '12345678', role: 'TEACHER' },
    })
    expect(spy).toHaveBeenCalledWith({ queryKey: adminKeys.orgMembers('org1') })
  })

  it('issue-reset-link mutation posts to the member endpoint and returns the path', async () => {
    apiMock.mockResolvedValue({ reset_path: '/reset-password?token=x' })
    const c = makeClient()
    const m = renderHook(() => useIssueMemberResetLink('org1'), {
      wrapper: wrapper(c),
    })
    const res = await m.result.current.mutateAsync('u1')
    expect(apiMock).toHaveBeenCalledWith(
      '/organizations/org1/members/u1/password-reset-link',
      { method: 'POST' },
    )
    expect(res.reset_path).toBe('/reset-password?token=x')
  })

  it('save-pricing mutation writes the cache and invalidates pricing', async () => {
    const fresh = { organization_id: 'org1', prices: {} }
    apiMock.mockResolvedValue(fresh)
    const c = makeClient()
    const spy = vi.spyOn(c, 'invalidateQueries')
    const m = renderHook(() => useSaveOrgPricing('org1'), { wrapper: wrapper(c) })
    await m.result.current.mutateAsync({ price_prep1_piasters: 10000 })
    expect(c.getQueryData(adminKeys.orgPricing('org1'))).toEqual(fresh)
    expect(spy).toHaveBeenCalledWith({ queryKey: adminKeys.orgPricing('org1') })
  })
})

describe('group C source guards', () => {
  const pages = import.meta.glob(
    [
      '../pages/Organizations.tsx',
      '../pages/Platform.tsx',
      '../pages/Subscription.tsx',
      '../pages/Reports.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>

  it('zero manual api() calls in the four pages', () => {
    for (const [path, src] of Object.entries(pages)) {
      expect(src, path).not.toMatch(/\bapi\s*[<(]/)
      expect(src, path).not.toContain("from '../lib/api'")
    }
  })

  it('money/percent formatting goes through lib/format, not formatEgp', () => {
    for (const [path, src] of Object.entries(pages)) {
      expect(src, path).not.toContain('formatEgp')
      // Organizations shows no money/dates; the other three must
      // format through the unified layer.
      if (!path.endsWith('Organizations.tsx')) {
        expect(src, path).toContain("from '../lib/format'")
      }
    }
  })

  it('Organizations and Platform forms use react-hook-form + zod', () => {
    const org = Object.entries(pages).find(([p]) => p.endsWith('Organizations.tsx'))![1]
    const platform = Object.entries(pages).find(([p]) => p.endsWith('Platform.tsx'))![1]
    for (const src of [org, platform]) {
      expect(src).toContain('useForm')
      expect(src).toContain('zodResolver')
    }
  })
})
