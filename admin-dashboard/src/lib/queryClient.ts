import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'
// One cache for the whole SPA: same path = same entry, in-flight
// requests dedupe, fresh data (30s) never refetches on remount/focus/
// reconnect — duplicate requests stay at 0 during navigation.
export const queryClient = new QueryClient({ defaultOptions: {
  queries: {
    staleTime: 30_000, gcTime: 5 * 60_000,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    retry: (count, error) =>
      !(error instanceof DOMException && error.name === 'AbortError') &&
      !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
      count < 1,
  },
  mutations: { retry: false },
}})
export const queryKeys = { api: (path: string) => ['api', path] as const }
