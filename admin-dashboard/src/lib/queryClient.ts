import { QueryClient } from '@tanstack/react-query'

/**
 * Shared TanStack Query client (Phase H1).
 *
 * "Stale time" = how long cached data counts as fresh: revisiting a page
 * within 30s shows the cached list instantly with no network request.
 * "GC time" = how long unused cached data is kept before being dropped.
 * refetchOnWindowFocus is OFF: switching back to the app on a phone
 * must not trigger surprise refetches (and extra data use).
 * retry is 1: one automatic retry on a transient failure, then the
 * error surface shows — no silent infinite retry loops.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})
