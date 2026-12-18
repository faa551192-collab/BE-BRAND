import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, withFinancePeriod } from './api'
import { queryClient, queryKeys } from './queryClient'
export const CACHE_TTL = 30_000
export const CACHE_GC = 5 * 60_000
export function clearApiCache() { queryClient.clear() }
// Cache key = the exact request path (finance period filled first), so
// useApi/cachedApi/direct api() callers share one entry — no duplicates.
export async function cachedApi<T>(path: string, force = false): Promise<T> {
  const full = withFinancePeriod(path)
  return queryClient.fetchQuery({ queryKey: queryKeys.api(full),
    queryFn: ({ signal }) => api<T>(full, { signal }),
    staleTime: force ? 0 : CACHE_TTL })
}
export function useApi<T>(path: string | null, _deps: unknown[] = []) {
  const client = useQueryClient()
  const full = path ? withFinancePeriod(path) : null
  const q = useQuery<T>({ queryKey: queryKeys.api(full ?? ''), enabled: !!full,
    queryFn: ({ signal }) => api<T>(full!, { signal }) })
  const aborted = q.error instanceof DOMException && q.error.name === 'AbortError'
  return { data: q.data ?? null,
    error: !q.error || aborted ? null
      : q.error instanceof ApiError ? q.error.message
      : 'حدث خطأ غير متوقع — حاول مرة أخرى',
    // Machine code (Batch D invite states) so screens can show the
    // precise message instead of a generic one.
    errorCode: !q.error || aborted ? null
      : q.error instanceof ApiError ? q.error.code : null,
    // Raw error object for F7b recovery classification (Wave 2b).
    errorObj: !q.error || aborted ? null : q.error,
    loading: !!full && q.isPending,
    reload: async () => { await q.refetch() },
    setData: (v: T | null | ((p: T | null) => T | null)) => {
      if (!full) return
      client.setQueryData<T>(queryKeys.api(full), prev => typeof v === 'function'
        ? (v as (p: T | null) => T | null)(prev ?? null) ?? undefined : v ?? undefined)
    } }
}
export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => { const f = () => setOn(navigator.onLine)
    addEventListener('online', f); addEventListener('offline', f)
    return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  return on
}
