/**
 * Admin/platform React Query hooks (internals wave, group C).
 *
 * Organizations / Platform / Subscription / Reports used to hand-roll
 * useEffect + setLoading + setError + a monolithic load() that
 * refetched everything after every write. These hooks follow the
 * lib/queries.ts pattern (Dashboard slice): one cached query per
 * resource/section, so a failing section shows its own error/empty
 * state and never blanks the page, and mutations invalidate only
 * the keys they actually changed.
 *
 * Permission behaviour is unchanged: endpoints, params and bodies
 * mirror exactly what the pages called before; the backend still
 * enforces every gate (Platform stays SUPER_ADMIN-only in the page
 * AND on the server). A failed platform section surfaces as a query
 * error the page renders in place (title + retry) — never a
 * silently vanished card or a false "empty" list.
 */
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { ApiError, api, fetchAllPages, qs } from './api'
import {
  getInvoicePaymentMethods,
  listSubscriptionInvoices,
  submitInvoicePaymentClaim,
  type PaymentMethodKind,
} from './vodafoneCash'
import type {
  AbuseFlags,
  AtRiskStudent,
  AuditLogEntry,
  Branch,
  CataloguePlan,
  ChurnRow,
  Group,
  GroupCompareRow,
  GroupReport,
  Member,
  MoneyOverview,
  OnboardingFunnel,
  OrgHealthRow,
  OrgPricing,
  Organization,
  Page,
  PlatformAnnouncement,
  PlatformAuditLogRow,
  PendingInvoiceClaim,
  PlatformOrgRow,
  PlatformPaymentConfig,
  PlatformStats,
  StarTeacherRow,
  Student,
  StudentReport,
  Subscription,
  SubscriptionPlan,
  SupportGrant,
  SupportTicket,
  SystemHealth,
} from './types'

export const adminKeys = {
  organization: (orgId: string | undefined) => ['organization', orgId] as const,
  orgMembers: (orgId: string | undefined) => ['organization', orgId, 'members'] as const,
  orgSubscription: (orgId: string | undefined) =>
    ['organization', orgId, 'subscription'] as const,
  orgPricing: (orgId: string | undefined) => ['organization', orgId, 'pricing'] as const,
  orgInvoices: (orgId: string | undefined) =>
    ['organization', orgId, 'subscription', 'invoices'] as const,
  orgPlanCatalogue: (orgId: string | undefined) =>
    ['organization', orgId, 'subscription', 'plans'] as const,
  reports: (orgId: string | undefined) => ['reports', orgId] as const,
  platform: ['platform'] as const,
}

// --- Organizations --------------------------------------------------------

export function useOrganization(orgId: string | undefined) {
  return useQuery({
    queryKey: adminKeys.organization(orgId),
    queryFn: () => api<Organization>(`/organizations/${orgId}`),
    enabled: !!orgId,
  })
}

/** Members page; a 403 (role may not list members) degrades to null,
 *  exactly like the old `.catch(() => null)` in the page load. */
export function useOrgMembersPage(orgId: string | undefined, page: number) {
  return useQuery({
    queryKey: [...adminKeys.orgMembers(orgId), page],
    queryFn: () =>
      api<Page<Member>>(
        `/organizations/${orgId}/members${qs({ page, per_page: 20 })}`,
      ).catch(() => null),
    enabled: !!orgId,
  })
}

export interface CreateOrgInput {
  name: string
  slug: string
  owner_phone: string
  owner_email?: string | null
  owner_password: string
  owner_full_name: string
}

export function useCreateOrganization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateOrgInput) =>
      api<Organization>('/organizations', { method: 'POST', body: input }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.platform }),
  })
}

export interface AddMemberInput {
  phone: string
  email?: string | null
  password: string
  full_name?: string
  role: string
  assistant_job?: string
}

export function useAddMember(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AddMemberInput) =>
      api(`/organizations/${orgId}/members`, { method: 'POST', body: input }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.orgMembers(orgId) }),
  })
}

export function useChangeMemberRole(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      api(`/organizations/${orgId}/members/${userId}`, {
        method: 'PATCH',
        body: { role },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.orgMembers(orgId) }),
  })
}

export function useRemoveMember(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) =>
      api(`/organizations/${orgId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.orgMembers(orgId) }),
  })
}

/** Staff-issued one-time password-reset link for a student/parent
 *  member (backend enforces role + org scope). Returns only the
 *  reset path — staff never set or see the new password. No cache
 *  invalidation: issuing a link changes no cached list. */
export function useIssueMemberResetLink(orgId: string | undefined) {
  return useMutation({
    mutationFn: (userId: string) =>
      api<{ reset_path: string }>(
        `/organizations/${orgId}/members/${userId}/password-reset-link`,
        { method: 'POST' },
      ),
  })
}

export interface CreateBranchInput {
  name: string
  address: string | null
  phone: string | null
}

function useInvalidateBranchesKey(orgId: string | undefined) {
  const queryClient = useQueryClient()
  // Same key lib/queries.ts useBranches caches under.
  return () => queryClient.invalidateQueries({ queryKey: ['branches', orgId] })
}

export function useCreateBranch(orgId: string | undefined) {
  const invalidate = useInvalidateBranchesKey(orgId)
  return useMutation({
    mutationFn: (input: CreateBranchInput) =>
      api<Branch>(`/organizations/${orgId}/branches`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: invalidate,
  })
}

/** PATCH a branch (set default) / DELETE it (deactivate). */
export function useUpdateBranch(orgId: string | undefined) {
  const invalidate = useInvalidateBranchesKey(orgId)
  return useMutation({
    mutationFn: ({
      branchId,
      method,
      body,
    }: {
      branchId: string
      method: 'PATCH' | 'DELETE'
      body?: Record<string, unknown>
    }) =>
      api(`/organizations/${orgId}/branches/${branchId}`, { method, body }),
    onSuccess: invalidate,
  })
}

/** Org identity save (OrgIdentityForm + Platform landing toggle). */
export function useUpdateOrgIdentity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      orgId,
      body,
    }: {
      orgId: string
      body: Record<string, unknown>
    }) => api(`/organizations/${orgId}/identity`, { method: 'PATCH', body }),
    onSuccess: (_data, { orgId }) => {
      void queryClient.invalidateQueries({
        queryKey: adminKeys.organization(orgId),
      })
      void queryClient.invalidateQueries({ queryKey: adminKeys.platform })
    },
  })
}

/** Refetch every mounted platform section (SupportGrantPanel's
 *  onChanged, the audit Search button — the old load() call sites). */
export function useInvalidatePlatform() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: adminKeys.platform })
}

// --- Subscription (org's own) ---------------------------------------------

export function useOrgSubscription(orgId: string | undefined) {
  return useQuery({
    queryKey: adminKeys.orgSubscription(orgId),
    queryFn: () => api<Subscription>(`/organizations/${orgId}/subscription`),
    enabled: !!orgId,
  })
}

/** Pricing is OWNER/ADMIN-only; an error hides the section (page
 *  checks isError), it never breaks the subscription view. */
export function useOrgPricing(orgId: string | undefined) {
  return useQuery({
    queryKey: adminKeys.orgPricing(orgId),
    queryFn: () => api<OrgPricing>(`/organizations/${orgId}/pricing`),
    enabled: !!orgId,
    retry: false,
  })
}

export function useSaveOrgPricing(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, number | null>) =>
      api<OrgPricing>(`/organizations/${orgId}/pricing`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(adminKeys.orgPricing(orgId), data)
      void queryClient.invalidateQueries({
        queryKey: adminKeys.orgPricing(orgId),
      })
    },
  })
}

/** Priced plan catalogue (Silver/Gold/Platinum, Dec 14) with
 *  monthly/term/school-year prices, for the org's own page. */
export function usePlanCatalogue(orgId: string | undefined) {
  return useQuery({
    queryKey: adminKeys.orgPlanCatalogue(orgId),
    queryFn: () =>
      api<CataloguePlan[]>(`/organizations/${orgId}/subscription/plans`),
    enabled: !!orgId,
    retry: false,
  })
}

/** Choose a plan + cycle: creates the renewal invoice (amount is
 *  the platform's, never the org's) and refreshes the list. */
export function useCreateSubscriptionInvoice(
  orgId: string | undefined,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { planId: string; billingCycle: string }) =>
      api(`/organizations/${orgId}/subscription/invoices`, {
        method: 'POST',
        body: {
          plan_id: input.planId,
          billing_cycle: input.billingCycle,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminKeys.orgInvoices(orgId),
      })
    },
  })
}

/** The org's own subscription invoices (Dec 13): the teacher pays
 *  a renewal invoice by Vodafone Cash / InstaPay to the platform
 *  destinations and submits a claim; no card checkout exists. A
 *  failing invoices read shows its own error in that section only. */
export function useOrgSubscriptionInvoices(orgId: string | undefined) {
  return useQuery({
    queryKey: adminKeys.orgInvoices(orgId),
    queryFn: () => listSubscriptionInvoices(orgId as string),
    enabled: !!orgId,
    retry: false,
  })
}

/** Platform payment destinations + claim state for one invoice,
 *  fetched when its pay dialog opens. */
export function useInvoicePaymentMethods(
  orgId: string | undefined,
  invoiceId: string | null,
) {
  return useQuery({
    queryKey: [...adminKeys.orgInvoices(orgId), invoiceId, 'payment-methods'],
    queryFn: () => getInvoicePaymentMethods(orgId as string, invoiceId as string),
    enabled: !!orgId && !!invoiceId,
    retry: false,
  })
}

export function useSubmitInvoicePaymentClaim(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      invoiceId: string
      method: PaymentMethodKind
      reference: string
      screenshot: File | null
    }) =>
      submitInvoicePaymentClaim(
        orgId as string,
        input.invoiceId,
        input.method,
        input.reference,
        input.screenshot,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminKeys.orgInvoices(orgId),
      })
      void queryClient.invalidateQueries({
        queryKey: adminKeys.orgSubscription(orgId),
      })
    },
  })
}

// --- Reports ---------------------------------------------------------------

/** Picker lists, gated by role exactly as the page did: student →
 *  own record, parent → children, staff → students + groups. */
export function useReportPickers(
  orgId: string | undefined,
  role: { isStudent: boolean; isParent: boolean },
) {
  const staff = !role.isStudent && !role.isParent
  const me = useQuery({
    queryKey: [...adminKeys.reports(orgId), 'me-student'],
    queryFn: () => api<Student>(`/me/student${qs({ organization_id: orgId })}`),
    enabled: !!orgId && role.isStudent,
  })
  const children = useQuery({
    queryKey: [...adminKeys.reports(orgId), 'children'],
    queryFn: () => api<Student[]>(`/me/children${qs({ organization_id: orgId })}`),
    enabled: !!orgId && role.isParent,
  })
  // Staff pick a student via server-side search (StudentPicker);
  // here we only need the org total for the hero count — one
  // per_page=1 request instead of fetch-all (40 capped requests
  // and a wrong, truncated count at 3,000 students).
  const students = useQuery({
    queryKey: [...adminKeys.reports(orgId), 'students-count'],
    queryFn: () =>
      api<Page<Student>>(
        `/students${qs({ organization_id: orgId, page: 1, per_page: 1 })}`,
      ),
    enabled: !!orgId && staff,
  })
  const groups = useQuery({
    queryKey: [...adminKeys.reports(orgId), 'groups-picker'],
    queryFn: async () => {
      const items = await fetchAllPages<Group>((page) =>
        api<Page<Group>>(
          `/groups${qs({ organization_id: orgId, page, per_page: 50 })}`,
        ),
      )
      return { items, total: items.length, page: 1, per_page: items.length }
    },
    enabled: !!orgId && staff,
  })
  const active = role.isStudent
    ? [me]
    : role.isParent
      ? [children]
      : [students, groups]
  return {
    // Only student/parent get a concrete list (own record /
    // children — small by definition). Staff use StudentPicker
    // search; `studentCount` is the real org total.
    students: role.isStudent
      ? me.data
        ? [me.data]
        : []
      : role.isParent
        ? (children.data ?? [])
        : [],
    studentCount: staff
      ? (students.data?.total ?? 0)
      : role.isStudent
        ? me.data
          ? 1
          : 0
        : (children.data?.length ?? 0),
    groups: groups.data?.items ?? [],
    isPending: active.some((q) => q.isPending),
    isError: active.some((q) => q.isError),
    error: active.find((q) => q.isError)?.error ?? null,
    refetch: () => active.forEach((q) => void q.refetch()),
  }
}

export function useStudentReport(
  orgId: string | undefined,
  studentId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...adminKeys.reports(orgId), 'student', studentId],
    queryFn: () =>
      api<StudentReport>(
        `/reports/students/${studentId}${qs({ organization_id: orgId })}`,
      ),
    enabled: !!orgId && !!studentId && enabled,
  })
}

export function useGroupReport(
  orgId: string | undefined,
  groupId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...adminKeys.reports(orgId), 'group', groupId],
    queryFn: () =>
      api<GroupReport>(`/reports/groups/${groupId}${qs({ organization_id: orgId })}`),
    enabled: !!orgId && !!groupId && enabled,
  })
}

export function useGroupCompare(orgId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...adminKeys.reports(orgId), 'compare'],
    queryFn: () =>
      api<GroupCompareRow[]>(`/reports/groups/compare${qs({ organization_id: orgId })}`),
    enabled: !!orgId && enabled,
  })
}

export function useAtRiskStudents(orgId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...adminKeys.reports(orgId), 'at-risk'],
    queryFn: () =>
      api<AtRiskStudent[]>(`/reports/at-risk${qs({ organization_id: orgId })}`),
    enabled: !!orgId && enabled,
  })
}

export function useAuditLogs(
  orgId: string | undefined,
  action: string,
  enabled: boolean,
  page = 1,
) {
  return useQuery({
    queryKey: [...adminKeys.reports(orgId), 'audit', action, page],
    queryFn: () =>
      api<Page<AuditLogEntry>>(
        `/audit-logs${qs({ organization_id: orgId, action: action || null, page, per_page: 20 })}`,
      ),
    enabled: !!orgId && enabled,
    placeholderData: keepPreviousData,
  })
}

// --- Platform (SUPER_ADMIN) ------------------------------------------------
// Core three (stats/orgs/plans) gate the page; every command-center
// section is its own query with its own loading/error surface,
// replacing the old Promise.allSettled monolith. `enabled` carries
// the page's isSuperAdmin gate so a non-admin never fires these
// requests. Transient failures (network/429/5xx) retry once — a
// single dropped request must not blank a section; a real 4xx
// surfaces immediately.

function retryTransientOnce(failureCount: number, error: unknown): boolean {
  return (
    failureCount < 1 &&
    (!(error instanceof ApiError) ||
      error.status === 0 ||
      error.status === 429 ||
      error.status >= 500)
  )
}

function platformSection<T>(name: string, path: string, enabled: boolean) {
  return {
    queryKey: [...adminKeys.platform, name] as const,
    queryFn: () => api<T>(path),
    enabled,
    retry: retryTransientOnce,
  }
}

export function usePlatformStats(enabled: boolean) {
  return useQuery(platformSection<PlatformStats>('stats', '/platform/stats', enabled))
}

export function usePlatformOrgs(
  params: { status: string; search: string; page: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...adminKeys.platform, 'organizations', params],
    queryFn: () =>
      api<Page<PlatformOrgRow>>(
        `/platform/organizations${qs({ status: params.status || null, q: params.search || null, page: params.page, per_page: 20 })}`,
      ),
    enabled,
    // Search/page changes keep the mounted table (and the focused
    // search input) instead of flashing the full-page spinner.
    placeholderData: keepPreviousData,
  })
}

export function usePlatformPlans(enabled: boolean) {
  return useQuery(
    platformSection<SubscriptionPlan[]>('plans', '/platform/plans', enabled),
  )
}

export function usePlatformMoney(enabled: boolean) {
  return useQuery(platformSection<MoneyOverview>('money', '/platform/money', enabled))
}

export function usePlatformPaymentConfig(enabled: boolean) {
  return useQuery(
    platformSection<PlatformPaymentConfig>(
      'payment-config',
      '/platform/payment-config',
      enabled,
    ),
  )
}

export function usePendingInvoiceClaims(enabled: boolean) {
  return useQuery(
    platformSection<PendingInvoiceClaim[]>(
      'subscription-invoice-claims',
      '/platform/subscription-invoice-claims',
      enabled,
    ),
  )
}

export function useReviewInvoiceClaim() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      organizationId: string
      invoiceId: string
      action: 'confirm' | 'reject'
      reason?: string
    }) =>
      api(
        `/platform/organizations/${input.organizationId}/subscription/invoices/${input.invoiceId}/payment-claim/${input.action}`,
        {
          method: 'POST',
          body:
            input.action === 'reject'
              ? { reason: input.reason ?? '' }
              : undefined,
        },
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.platform }),
  })
}

export function usePlatformOrgHealth(enabled: boolean) {
  return useQuery(
    platformSection<OrgHealthRow[]>('org-health', '/platform/org-health', enabled),
  )
}

export function usePlatformChurn(enabled: boolean) {
  return useQuery(platformSection<ChurnRow[]>('churn', '/platform/churn', enabled))
}

export function usePlatformFunnel(enabled: boolean) {
  return useQuery(
    platformSection<OnboardingFunnel>('onboarding', '/platform/onboarding', enabled),
  )
}

export function usePlatformStars(enabled: boolean) {
  return useQuery(
    platformSection<StarTeacherRow[]>('star-teachers', '/platform/star-teachers', enabled),
  )
}

export function usePlatformTickets(enabled: boolean, page = 1) {
  return useQuery({
    queryKey: [...adminKeys.platform, 'tickets', page] as const,
    queryFn: () =>
      api<{ items: SupportTicket[]; total: number }>(
        `/platform/support/tickets${qs({ page, per_page: 20 })}`,
      ),
    enabled,
    retry: retryTransientOnce,
    placeholderData: keepPreviousData,
  })
}

export function usePlatformGrants(enabled: boolean) {
  return useQuery(
    platformSection<SupportGrant[]>('grants', '/platform/support/grants', enabled),
  )
}

export function usePlatformAbuse(enabled: boolean) {
  return useQuery(platformSection<AbuseFlags>('abuse', '/platform/abuse', enabled))
}

export function usePlatformAnnouncements(enabled: boolean) {
  return useQuery(
    platformSection<PlatformAnnouncement[]>(
      'announcements',
      '/platform/announcements',
      enabled,
    ),
  )
}

export function usePlatformSystemHealth(enabled: boolean) {
  return useQuery(
    platformSection<SystemHealth>('system-health', '/platform/system-health', enabled),
  )
}

export function usePlatformAudit(action: string, enabled: boolean, page = 1) {
  return useQuery({
    queryKey: [...adminKeys.platform, 'audit-logs', action, page],
    queryFn: () =>
      api<{ items: PlatformAuditLogRow[]; total: number }>(
        `/platform/audit-logs${qs({ action: action || null, page, per_page: 20 })}`,
      ),
    enabled,
    retry: retryTransientOnce,
    placeholderData: keepPreviousData,
  })
}

/** Edit drawer data for one org (subscription + pricing), fetched
 *  only while that org is being edited. */
export function usePlatformOrgSubscription(orgId: string | null) {
  return useQuery({
    queryKey: [...adminKeys.platform, 'org-subscription', orgId],
    queryFn: () =>
      api<Subscription>(`/platform/organizations/${orgId}/subscription`),
    enabled: !!orgId,
  })
}

export function usePlatformOrgPricing(orgId: string | null) {
  return useQuery({
    queryKey: [...adminKeys.platform, 'org-pricing', orgId],
    queryFn: () => api<OrgPricing>(`/platform/organizations/${orgId}/pricing`),
    enabled: !!orgId,
  })
}

function usePlatformMutation<TInput, TData>(
  mutationFn: (input: TInput) => Promise<TData>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    // Any platform write can move stats/orgs/plans/sections; the old
    // page refetched everything via load(), invalidation is the
    // cached equivalent (only mounted queries actually refetch).
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.platform }),
  })
}

export function useSavePlatformPricing() {
  return usePlatformMutation(
    ({ orgId, body }: { orgId: string; body: Record<string, number | null> }) =>
      api<OrgPricing>(`/platform/organizations/${orgId}/pricing`, {
        method: 'PATCH',
        body,
      }),
  )
}

export function useCreateTicket() {
  return usePlatformMutation(
    (body: { organization_id: string; subject: string; note: string | null }) =>
      api<SupportTicket>('/platform/support/tickets', { method: 'POST', body }),
  )
}

export function useSetTicketStatus() {
  return usePlatformMutation(
    ({ id, status }: { id: string; status: string }) =>
      api<SupportTicket>(`/platform/support/tickets/${id}`, {
        method: 'PATCH',
        body: { status },
      }),
  )
}

export function useOrgControl() {
  return usePlatformMutation(
    ({
      orgId,
      action,
      reason,
    }: {
      orgId: string
      action: 'warn' | 'suspend'
      reason: string
    }) =>
      api(`/platform/organizations/${orgId}/${action}`, {
        method: 'POST',
        body: { reason },
      }),
  )
}

export function useCreateAnnouncement() {
  return usePlatformMutation((body: { title: string; body: string }) =>
    api<PlatformAnnouncement>('/platform/announcements', {
      method: 'POST',
      body,
    }),
  )
}

export function useRetractAnnouncement() {
  return usePlatformMutation((id: string) =>
    api<PlatformAnnouncement>(`/platform/announcements/${id}`, {
      method: 'PATCH',
      body: { is_active: false },
    }),
  )
}

export function useSavePlatformSubscription() {
  return usePlatformMutation(
    ({
      orgId,
      planId,
      status,
    }: {
      orgId: string
      planId?: string
      status?: string
    }) =>
      api<Subscription>(`/platform/organizations/${orgId}/subscription`, {
        method: 'PATCH',
        body: { plan_id: planId, status },
      }),
  )
}

export interface CreatePlanInput {
  name: string
  slug: string
  description: string | null
  grade_level: string | null
  price_monthly_piasters: number
  currency: string
  trial_days: number
  max_students: number | null
  max_groups: number | null
  max_teachers: number | null
  max_video_lessons: number | null
  max_storage_mb?: number | null
  is_default: boolean
}

export function useCreatePlan() {
  return usePlatformMutation((body: CreatePlanInput) =>
    api<SubscriptionPlan>('/platform/plans', { method: 'POST', body }),
  )
}

/** PATCH a plan: set default / toggle active / edit price+trial. */
export function usePatchPlan() {
  return usePlatformMutation(
    ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api<SubscriptionPlan>(`/platform/plans/${id}`, {
        method: 'PATCH',
        body,
      }),
  )
}
