/**
 * React Query hooks for shared components (frontend internals wave,
 * finish step) — the last components that fetched with their own
 * useEffect + manual loading state: QrCardsPrintDialog,
 * StudentFileDialog (transfer group picker) and Retention
 * (group delete + homework months). OrgIdentityForm reuses
 * useUpdateOrgIdentity from queries-admin.ts (same endpoint).
 *
 * Keys deliberately share the prefixes the pages already use
 * (['groups', org], ['homework', org]) so a mutation here also
 * refreshes the Groups/Homework page caches, and vice versa.
 * Endpoints/params mirror exactly what the components called
 * before, so behaviour and permissions are unchanged — the API
 * still enforces who may delete a group or close a month.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, qs } from './api'
import { getStudentQr, type StudentQr } from './phase19'
import type { Group, HomeworkMonth, Page, Student } from './types'

// --- QrCardsPrintDialog -----------------------------------------------------

export interface QrCardsResult {
  cards: StudentQr[]
  /** Students with no code (or whose card failed to load). */
  skipped: number
}

/**
 * Every QR card for a group (Phase 19 print sheet). Students
 * without a code are counted as skipped — the backend answers
 * 422 for them, so their card is fetched only when a code
 * exists — and one bad card must not hide the rest of the group.
 */
export function useQrCards(orgId: string, groupId: string) {
  return useQuery({
    queryKey: ['qr-cards', orgId, groupId],
    queryFn: async (): Promise<QrCardsResult> => {
      const students = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, group_id: groupId, per_page: 100 })}`,
      )
      const cards: StudentQr[] = []
      let skipped = 0
      for (const s of students.items) {
        if (!s.code) {
          skipped += 1
          continue
        }
        try {
          cards.push(await getStudentQr(orgId, s.id))
        } catch {
          skipped += 1
        }
      }
      return { cards, skipped }
    },
    enabled: !!orgId && !!groupId,
  })
}

// --- StudentFileDialog (transfer picker) ------------------------------------

/**
 * All groups (first 100) for the transfer target picker. Shares
 * the ['groups', org, 'picker-100'] key with useGroupsPicker
 * (queries-students.ts) — same endpoint, same payload — and is
 * fetched only once the transfer card is opened (`enabled`),
 * like the old on-open fetch. A failed load degrades to an
 * empty list in the dialog, as before.
 */
export function useTransferGroups(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['groups', orgId, 'picker-100'],
    queryFn: async () => {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      return data.items
    },
    enabled: enabled && !!orgId,
  })
}

// --- Retention: group delete --------------------------------------------------

/**
 * Delete a group WITH ALL its details (owner spec Dec 12).
 * Owner-only — the button is hidden for everyone else and the
 * API enforces it; `confirmName` is the typed exact-name
 * confirmation the backend re-checks. Invalidates the groups
 * family (list + teacher/dashboard hubs) on success.
 */
export function useDeleteGroup(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      groupId,
      confirmName,
    }: {
      groupId: string
      confirmName: string
    }) =>
      api(`/groups/${groupId}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
        body: { confirm_name: confirmName },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['groups', orgId] })
      void queryClient.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
      void queryClient.invalidateQueries({
        queryKey: ['dashboard', orgId, 'hub'],
      })
    },
  })
}

// --- Retention: homework months ---------------------------------------------

/**
 * A group's homework months with their honest state (open /
 * closed / archived). A failed load hides the bar entirely
 * (the component renders nothing for an empty list), exactly
 * like the old catch-and-clear.
 */
export function useHomeworkMonths(orgId: string, groupId: string) {
  return useQuery({
    queryKey: ['homework', orgId, 'months', groupId],
    queryFn: () =>
      api<HomeworkMonth[]>(
        `/homework/months${qs({ organization_id: orgId, group_id: groupId })}`,
      ),
    enabled: !!orgId && !!groupId,
  })
}

/** Close one homework month; refreshes the months bar and the
 *  homework list (closed months accept no submissions/edits). */
export function useCloseHomeworkMonth(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ groupId, month }: { groupId: string; month: string }) =>
      api(`/homework/months/close${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { group_id: groupId, month },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['homework', orgId] }),
  })
}
