/**
 * TanStack Query hooks (Phase H1 — Speed).
 *
 * Before H1 every page fetched with its own useEffect + manual loading
 * state, so every visit re-fetched everything and showed a spinner.
 * These hooks cache the response under a query key, so a revisit within
 * the stale time (30s) renders instantly from cache with no request,
 * and a background refetch only happens once the data is stale.
 * The existing `api()` helper stays the fetcher — auth + silent refresh
 * on 401 are unchanged.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, qs } from './api'
import type {
  Arrears,
  Branch,
  Fee,
  NotificationItem,
  Page,
  Student,
  Subscription,
} from './types'

export interface StudentsParams {
  q?: string
  grade_level?: string
  /** Phase 17 Step 2: filter to one branch of the org. */
  branch_id?: string
  /** Phase 20A: include archived students (default: active only). */
  include_archived?: boolean
  /** Phase 20A: list only archived students. */
  archived_only?: boolean
  page: number
  per_page?: number
}

/** Phase 17 Step 2: the org's branches, cached like the students list. */
export function useBranches(orgId: string | undefined) {
  return useQuery({
    queryKey: ['branches', orgId],
    queryFn: () =>
      api<Page<Branch>>(
        `/organizations/${orgId}/branches${qs({ per_page: 100 })}`,
      ),
    enabled: !!orgId,
  })
}

/** Invalidate the cached branches list (after create/update/deactivate). */
export function useInvalidateBranches() {
  const queryClient = useQueryClient()
  return (orgId: string | undefined) =>
    queryClient.invalidateQueries({ queryKey: ['branches', orgId] })
}

export function useStudents(
  orgId: string | undefined,
  params: StudentsParams,
) {
  return useQuery({
    queryKey: ['students', orgId, params],
    queryFn: () =>
      api<Page<Student>>(
        `/students${qs({ organization_id: orgId, ...params })}`,
      ),
    enabled: !!orgId,
  })
}

export interface DashboardData {
  students: Page<Student>
  arrears: Arrears | null
  fees: Page<Fee> | null
  subscription: Subscription | null
}

/** The dashboard's four parallel calls, now one cached query. */
export function useDashboard(orgId: string | undefined) {
  return useQuery({
    queryKey: ['dashboard', orgId],
    queryFn: async (): Promise<DashboardData> => {
      const [students, arrears, fees, subscription] = await Promise.all([
        api<Page<Student>>(
          `/students${qs({ organization_id: orgId, per_page: 5 })}`,
        ),
        // Finance is OWNER/ADMIN only; a teacher sees 403 — empty, not error.
        api<Arrears>(
          `/finance/arrears${qs({ organization_id: orgId, per_page: 1 })}`,
        ).catch(() => null),
        api<Page<Fee>>(
          `/fees${qs({ organization_id: orgId, per_page: 5 })}`,
        ).catch(() => null),
        // Phase 14: subscription banner (OWNER/ADMIN only; 403 → absent).
        api<Subscription>(`/organizations/${orgId}/subscription`).catch(
          () => null,
        ),
      ])
      return { students, arrears, fees, subscription }
    },
    enabled: !!orgId,
  })
}

export function useNotifications(
  orgId: string | undefined,
  params: { unreadOnly: boolean; page: number },
) {
  return useQuery({
    queryKey: ['notifications', orgId, params],
    queryFn: () =>
      api<Page<NotificationItem>>(
        `/notifications${qs({
          organization_id: orgId,
          unread_only: params.unreadOnly ? 1 : null,
          page: params.page,
          per_page: 20,
        })}`,
      ),
    enabled: !!orgId,
  })
}

/**
 * Optimistic "mark all as read" (Phase H1).
 *
 * Optimistic UI = the interface updates immediately, before the server
 * answers, and rolls back if the server fails — the user never waits
 * on the network for an action whose result is already known.
 *
 * onMutate: snapshot every cached notifications page for this org,
 * then mark all its items read in the cache at once — the unread chips
 * disappear instantly. onError: restore the snapshot. No invalidation
 * on success: the mutation's effect is exactly the optimistic state
 * (the server marked the same rows read), so a refetch would only
 * re-download the same list; the next stale refetch picks up any
 * server-side change.
 */
export function useMarkAllRead(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api(`/notifications/read-all${qs({ organization_id: orgId })}`, {
        method: 'POST',
      }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['notifications', orgId] })
      const previous = queryClient.getQueriesData<Page<NotificationItem>>({
        queryKey: ['notifications', orgId],
      })
      queryClient.setQueriesData<Page<NotificationItem>>(
        { queryKey: ['notifications', orgId] },
        (old) =>
          old
            ? {
                ...old,
                items: old.items.map((n) => ({ ...n, is_read: true })),
              }
            : old,
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      context?.previous.forEach(([key, data]) => {
        queryClient.setQueryData(key, data)
      })
    },
  })
}

/** Invalidate the cached students list (after create/update/delete/import). */
export function useInvalidateStudents() {
  const queryClient = useQueryClient()
  return (orgId: string | undefined) =>
    queryClient.invalidateQueries({ queryKey: ['students', orgId] })
}
