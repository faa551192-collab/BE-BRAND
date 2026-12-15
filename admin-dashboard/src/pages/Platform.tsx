import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, planNameLabel, subscriptionStatusLabel, useLang, gradeLabel, type TranslationKey } from '../lib/i18n'
import {
  egpToPiasters,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatMoney,
  formatPercent,
  piastersToEgp,
} from '../lib/format'
import {
  useCreateAnnouncement,
  useCreatePlan,
  useCreateTicket,
  useInvalidatePlatform,
  useOrgControl,
  usePatchPlan,
  usePlatformAbuse,
  usePlatformAnnouncements,
  usePlatformAudit,
  usePlatformChurn,
  usePlatformFunnel,
  usePlatformGrants,
  usePlatformMoney,
  usePendingInvoiceClaims,
  usePlatformOrgHealth,
  usePlatformPaymentConfig,
  useReviewInvoiceClaim,
  usePlatformOrgPricing,
  usePlatformOrgSubscription,
  usePlatformOrgs,
  usePlatformPlans,
  usePlatformStars,
  usePlatformStats,
  usePlatformSystemHealth,
  usePlatformTickets,
  useRetractAnnouncement,
  useSavePlatformPricing,
  useSavePlatformSubscription,
  useSetTicketStatus,
  useUpdateOrgIdentity,
} from '../lib/queries-admin'
import type {
  PlatformOrgRow,
  SubscriptionPlan,
  SupportTicket,
} from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  useClientPage,
} from '../components/ui'
import { CocktailCta, CocktailRing, CocktailTicket, CocktailTitle } from '../components/cocktail'
import { useTrialApplications } from '../lib/trialApplications'
import { SupportGrantPanel } from '../components/GapQuickWins'
import { DataTable } from '../components/DataTable'
import { TrialApplicationsPanel } from '../components/TrialApplicationsPanel'

const STATUS_OPTIONS = ['trial', 'active', 'past_due', 'suspended', 'cancelled']

const STATUS_LABEL: Record<string, TranslationKey> = {
  trial: 'statusTrial',
  active: 'statusActive',
  past_due: 'statusPastDue',
  suspended: 'statusSuspended',
  cancelled: 'statusCancelled',
}

const HEALTH_LABEL: Record<string, TranslationKey> = {
  live: 'orgStatusLive',
  dead: 'orgStatusDead',
  at_risk: 'orgStatusAtRisk',
}

const CHURN_REASON_LABEL: Record<string, TranslationKey> = {
  past_due: 'churnReasonPastDue',
  trial_ending_soon: 'churnReasonTrialEnding',
  inactive: 'churnReasonInactive',
  low_health_score: 'churnReasonLowScore',
}

const CHURN_ACTION_LABEL: Record<string, TranslationKey> = {
  send_renewal_reminder: 'suggestedActionRenewal',
  offer_paid_plan_before_trial_ends: 'suggestedActionOfferPlan',
  check_in_offer_setup_help: 'suggestedActionCheckIn',
}

const FUNNEL_STAGE_LABEL: Record<string, TranslationKey> = {
  created: 'stageCreated',
  group_added: 'stageGroupAdded',
  students_added: 'stageStudentsAdded',
  first_attendance: 'stageFirstAttendance',
}

const TICKET_STATUS_LABEL: Record<string, TranslationKey> = {
  open: 'ticketOpen',
  in_progress: 'ticketInProgress',
  resolved: 'ticketResolved',
}

const ABUSE_REASON_LABEL: Record<string, TranslationKey> = {
  abnormal_students: 'abuseReasonAbnormalStudents',
  suspicious_name: 'abuseReasonSuspiciousName',
}

// Audit event code -> i18n key (auditAction*); unknown codes fall
// back to the generic «إجراء آخر» label (raw codes never leak).
const AUDIT_ACTION_LABEL: Record<string, TranslationKey> = {
  'auth.login': 'auditActionAuthLogin',
  'auth.logout': 'auditActionAuthLogout',
  'auth.login_failed': 'auditActionAuthLoginFailed',
  'auth.register': 'auditActionAuthRegister',
  'organization.created': 'auditActionOrganizationCreated',
  'organization.updated': 'auditActionOrganizationUpdated',
  'organization.warned': 'auditActionOrganizationWarned',
  'organization.suspended': 'auditActionOrganizationSuspended',
  'subscription.created': 'auditActionSubscriptionCreated',
  'subscription.updated': 'auditActionSubscriptionUpdated',
  'plan.created': 'auditActionPlanCreated',
  'plan.updated': 'auditActionPlanUpdated',
  'announcement.created': 'auditActionAnnouncementCreated',
  'announcement.retracted': 'auditActionAnnouncementRetracted',
  'student.created': 'auditActionStudentCreated',
  'student.imported': 'auditActionStudentImported',
  'payment.recorded': 'auditActionPaymentRecorded',
  'support.grant_created': 'auditActionSupportGrantCreated',
  'support.ticket_created': 'auditActionSupportTicketCreated',
  // Aliases for the exact codes the backend emits (platform_admin.py,
  // core.py) — without these the labels above are unreachable and the
  // audit log shows the generic fallback for real events.
  'org.created': 'auditActionOrganizationCreated',
  'org.updated': 'auditActionOrganizationUpdated',
  'org_warned': 'auditActionOrganizationWarned',
  'org_suspended': 'auditActionOrganizationSuspended',
  'subscription.changed': 'auditActionSubscriptionUpdated',
  'platform_announcement.created': 'auditActionAnnouncementCreated',
  'payments.recorded': 'auditActionPaymentRecorded',
  'support_access_granted': 'auditActionSupportGrantCreated',
  'support_ticket.created': 'auditActionSupportTicketCreated',
  'fees.created': 'auditActionFeesCreated',
}

function fmtDate(value: string | null | undefined, lang: string): string {
  if (!value) return ''
  return formatDate(value, lang === 'en' ? 'en' : 'ar')
}

interface SectionQuery {
  isPending: boolean
  isError: boolean
  error: unknown
  data?: unknown
  refetch: () => unknown
}

/**
 * One platform section's loading/error surface. A failed section
 * must SAY it failed (title + retry) — the old behaviour hid the
 * card entirely, so a dead endpoint looked like "no data" and the
 * super admin had no way to retry short of reloading the page.
 * With stale data present the content below still renders and this
 * is just the error strip above it.
 */
function SectionState({ title, query, bare = false }: { title: string; query: SectionQuery; bare?: boolean }) {
  const { t } = useLang()
  if (query.isError) {
    const message =
      query.error instanceof Error
        ? apiErrorLabel(t, query.error.message)
        : t.unknownError
    if (query.data !== undefined || bare) {
      return (
        <div className={bare ? 'mb-3' : 'mt-6'}>
          <ErrorBox message={message} onRetry={() => void query.refetch()} />
        </div>
      )
    }
    return (
      <Card className="mt-6 p-5">
        <h2 className="mb-3 font-bold text-text">{title}</h2>
        <ErrorBox message={message} onRetry={() => void query.refetch()} />
      </Card>
    )
  }
  if (query.isPending && query.data === undefined) {
    if (bare) return <SkeletonRows rows={2} />
    return (
      <Card className="mt-6 p-5">
        <h2 className="mb-3 font-bold text-text">{title}</h2>
        <SkeletonRows rows={2} />
      </Card>
    )
  }
  return null
}

/** Phase 14: the platform admin page (SUPER_ADMIN only). Real data from
 * the backend — platform stats, every organization's subscription,
 * plan management. Changing a plan or a subscription status calls the
 * platform endpoints; the backend enforces the gates and writes the
 * audit event. No payment is taken here: billing is manual by default
 * and Stripe is not wired live (see DECISION_LOG D-010). */
export default function Platform() {
  const { t, lang } = useLang()
  const { isSuperAdmin } = useAuth()
  const [auditAction, setAuditAction] = useState('')
  const [showNewTicket, setShowNewTicket] = useState(false)
  const [ticketError, setTicketError] = useState<string | null>(null)
  const [controlOrgId, setControlOrgId] = useState('')
  const [controlReason, setControlReason] = useState('')
  const [controlError, setControlError] = useState<string | null>(null)
  const [controlDone, setControlDone] = useState<string | null>(null)
  const [showNewAnnouncement, setShowNewAnnouncement] = useState(false)
  const [announcementError, setAnnouncementError] = useState<string | null>(null)
  const [priceEgp, setPriceEgp] = useState({ prep1: '', prep2: '', prep3: '' })
  const [pricingError, setPricingError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  // Step 5: the inputs own their text; the query value follows
  // after a short debounce, and a reload never unmounts the page
  // (the old full-page Spinner stole focus after one keystroke).
  const [searchInput, setSearchInput] = useState('')
  const [auditInput, setAuditInput] = useState('')
  const [pendingControl, setPendingControl] = useState<'warn' | 'suspend' | null>(null)
  const [confirmAnnouncement, setConfirmAnnouncement] = useState(false)
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null)
  const [planEdit, setPlanEdit] = useState({ price_egp: '', trial_days: '' })
  const [page, setPage] = useState(1)
  const [ticketsPage, setTicketsPage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const [editing, setEditing] = useState<PlatformOrgRow | null>(null)
  const [editPlanId, setEditPlanId] = useState('')
  const [editStatus, setEditStatus] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showNewPlan, setShowNewPlan] = useState(false)
  const [planError, setPlanError] = useState<string | null>(null)

  // Per-section queries (lib/queries-admin.ts), all gated on
  // isSuperAdmin exactly as the page was: a non-admin fires no
  // platform request and sees the same header-only screen; the
  // backend enforces SUPER_ADMIN on every endpoint regardless.
  // Core three (stats/orgs/plans) gate the page; each
  // command-center section shows its own loading/error surface
  // (SectionState) instead of silently vanishing.
  const statsQ = usePlatformStats(isSuperAdmin)
  const pendingTrialsQ = useTrialApplications('pending', isSuperAdmin)
  const orgsQ = usePlatformOrgs({ status: statusFilter, search, page }, isSuperAdmin)
  const plansQ = usePlatformPlans(isSuperAdmin)
  const moneyQ = usePlatformMoney(isSuperAdmin)
  const paymentConfigQ = usePlatformPaymentConfig(isSuperAdmin)
  const pendingClaimsQ = usePendingInvoiceClaims(isSuperAdmin)
  const reviewClaimM = useReviewInvoiceClaim()
  const [claimRejectReasons, setClaimRejectReasons] = useState<Record<string, string>>({})
  const [claimError, setClaimError] = useState<string | null>(null)
  const orgHealthQ = usePlatformOrgHealth(isSuperAdmin)
  const churnQ = usePlatformChurn(isSuperAdmin)
  const funnelQ = usePlatformFunnel(isSuperAdmin)
  const starsQ = usePlatformStars(isSuperAdmin)
  const ticketsQ = usePlatformTickets(isSuperAdmin, ticketsPage)
  const grantsQ = usePlatformGrants(isSuperAdmin)
  const abuseQ = usePlatformAbuse(isSuperAdmin)
  const announcementsQ = usePlatformAnnouncements(isSuperAdmin)
  const systemHealthQ = usePlatformSystemHealth(isSuperAdmin)
  const auditQ = usePlatformAudit(auditAction, isSuperAdmin, auditPage)
  const editSubQ = usePlatformOrgSubscription(editing?.organization_id ?? null)
  const editPricingQ = usePlatformOrgPricing(editing?.organization_id ?? null)

  const stats = statsQ.data ?? null
  const orgs = orgsQ.data ?? null
  const plans = plansQ.data ?? []
  const money = moneyQ.data ?? null
  const paymentConfig = paymentConfigQ.data ?? null
  const pendingClaims = pendingClaimsQ.data ?? []
  const orgHealth = orgHealthQ.data ?? null
  const churn = churnQ.data ?? null
  const funnel = funnelQ.data ?? null
  const stars = starsQ.data ?? null
  const tickets = ticketsQ.data?.items ?? null
  const ticketsTotal = ticketsQ.data?.total ?? 0
  const grants = grantsQ.data ?? null
  const abuse = abuseQ.data ?? null
  const announcements = announcementsQ.data ?? null
  const systemHealth = systemHealthQ.data ?? null
  const auditRows = auditQ.data?.items ?? null
  const auditTotal = auditQ.data?.total ?? 0
  // Bare-array sections (no server page yet): render 20/page.
  const healthPager = useClientPage(orgHealth ?? [])
  const churnPager = useClientPage(churn ?? [])
  const grantsPager = useClientPage(grants ?? [])
  const announcementsPager = useClientPage(announcements ?? [])
  // A malformed pricing payload must never take the page down.
  const pricing =
    editPricingQ.data &&
    typeof editPricingQ.data === 'object' &&
    editPricingQ.data.prices &&
    typeof editPricingQ.data.prices === 'object'
      ? editPricingQ.data
      : null

  const invalidatePlatform = useInvalidatePlatform()
  const savePricingM = useSavePlatformPricing()
  const createTicketM = useCreateTicket()
  const setTicketStatusM = useSetTicketStatus()
  const orgControlM = useOrgControl()
  const createAnnouncementM = useCreateAnnouncement()
  const retractAnnouncementM = useRetractAnnouncement()
  const saveSubscriptionM = useSavePlatformSubscription()
  const updateIdentityM = useUpdateOrgIdentity()
  const createPlanM = useCreatePlan()
  const patchPlanM = usePatchPlan()
  const busy =
    savePricingM.isPending ||
    createTicketM.isPending ||
    setTicketStatusM.isPending ||
    orgControlM.isPending ||
    createAnnouncementM.isPending ||
    retractAnnouncementM.isPending ||
    updateIdentityM.isPending ||
    createPlanM.isPending ||
    patchPlanM.isPending
  const saving = saveSubscriptionM.isPending
  // Synchronous double-submit guard for the three create panels:
  // `busy`/disabled only flip after a re-render, so two fast taps
  // (or Enter + tap) could both pass before isPending shows.
  const creatingRef = useRef(false)

  const errLabel = (err: unknown) =>
    err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError

  // Create panels are react-hook-form + Zod (in-place field errors);
  // the small inline editors (control/pricing/plan-edit/subscription)
  // stay controlled state tied to the selected row.
  const required = z.string().trim().min(1, t.fieldRequired)
  const ticketForm = useForm({
    resolver: zodResolver(
      z.object({ organization_id: required, subject: required, note: z.string() }),
    ),
    defaultValues: { organization_id: '', subject: '', note: '' },
  })
  const announcementForm = useForm({
    resolver: zodResolver(z.object({ title: required, body: required })),
    defaultValues: { title: '', body: '' },
  })
  const planForm = useForm({
    resolver: zodResolver(
      z.object({
        name: required,
        slug: required,
        description: z.string(),
        grade_level: z.string(),
        // The form works in EGP — a human types "250" meaning 250 EGP.
        // Convert to integer piasters only at the API boundary;
        // the backend still stores money as integer piasters.
        price_monthly_egp: z.coerce.number().min(0, t.invalidPrice),
        trial_days: z.coerce.number().int().min(0, t.fieldRequired),
        max_students: z.string(),
        max_groups: z.string(),
        max_teachers: z.string(),
        max_video_lessons: z.string(),
      }),
    ),
    defaultValues: {
      name: '',
      slug: '',
      description: '',
      grade_level: '',
      price_monthly_egp: 0,
      trial_days: 30,
      max_students: '',
      max_groups: '',
      max_teachers: '',
      max_video_lessons: '',
    },
  })
  const newTicket = ticketForm.watch()
  const newAnnouncement = announcementForm.watch()
  const newPlan = planForm.watch()

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(id)
  }, [searchInput])

  useEffect(() => {
    const id = window.setTimeout(() => { setAuditAction(auditInput.trim()); setAuditPage(1) }, 350)
    return () => window.clearTimeout(id)
  }, [auditInput])

  // Seed the edit drawer once per opened org (subscription +
  // pricing queries); later refetches must not stomp typed values.
  const seededOrgRef = useRef<string | null>(null)
  useEffect(() => {
    if (!editing) {
      seededOrgRef.current = null
      return
    }
    if (seededOrgRef.current === editing.organization_id) return
    if (editSubQ.data) {
      setEditPlanId(editSubQ.data.plan_id)
      setEditStatus(editSubQ.data.status)
    }
    if (pricing) {
      const toEgp = (p: number | null) => (p === null ? '' : String(piastersToEgp(p)))
      setPriceEgp({
        prep1: toEgp(pricing.prices.prep1?.override_piasters ?? null),
        prep2: toEgp(pricing.prices.prep2?.override_piasters ?? null),
        prep3: toEgp(pricing.prices.prep3?.override_piasters ?? null),
      })
    }
    if (editSubQ.data && pricing) seededOrgRef.current = editing.organization_id
    if (editSubQ.isError) setSaveError(errLabel(editSubQ.error))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, editSubQ.data, editSubQ.isError, pricing])

  if (!isSuperAdmin) {
    return <PageHeader title={t.platform} subtitle={t.error} />
  }
  const corePending = statsQ.isPending || orgsQ.isPending || plansQ.isPending
  const coreError = [statsQ, orgsQ, plansQ].find((q) => q.isError && !q.data)
  if (corePending)
    return (
      <div>
        <PageHeader title={t.platform} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <div className="mt-6">
          <SkeletonRows rows={4} />
        </div>
      </div>
    )
  if (coreError)
    return (
      <ErrorBox
        message={errLabel(coreError.error)}
        onRetry={() => {
          void statsQ.refetch()
          void orgsQ.refetch()
          void plansQ.refetch()
        }}
      />
    )

  const openEdit = (row: PlatformOrgRow) => {
    setEditing(row)
    setSaveError(null)
    setPricingError(null)
    setPriceEgp({ prep1: '', prep2: '', prep3: '' })
    seededOrgRef.current = null
  }

  // Phase 22A: per-org price override — the form works in EGP, the
  // API takes integer piasters; blank clears the override back to
  // the platform default. Only grades the admin touched are sent.
  const savePricing = async () => {
    if (busy || !editing) return
    setPricingError(null)
    const body: Record<string, number | null> = {}
    const grades = ['prep1', 'prep2', 'prep3'] as const
    for (const g of grades) {
      const raw = priceEgp[g]
      if (raw.trim() === '') {
        // Blank means "clear the override" only when one existed.
        if (pricing?.prices[g]?.override_piasters != null) body[`${g}_piasters`] = null
      } else if (!Number.isFinite(Number(raw)) || Number(raw) <= 0) {
        setPricingError(t.invalidPrice)
        return
      } else {
        body[`${g}_piasters`] = egpToPiasters(Number(raw))
      }
    }
    try {
      await savePricingM.mutateAsync({ orgId: editing.organization_id, body })
      seededOrgRef.current = null
      toast.success(t.pricingSaved)
    } catch (err) {
      setPricingError(errLabel(err))
    }
  }

  const createTicket = ticketForm.handleSubmit(async (values) => {
    if (creatingRef.current) return
    creatingRef.current = true
    setTicketError(null)
    try {
      await createTicketM.mutateAsync({
        organization_id: values.organization_id,
        subject: values.subject.trim(),
        note: values.note.trim() || null,
      })
      setShowNewTicket(false)
      ticketForm.reset()
      toast.success(t.ticketCreated)
    } catch (err) {
      setTicketError(errLabel(err))
    } finally {
      creatingRef.current = false
    }
  })

  const setTicketStatus = async (ticket: SupportTicket, status: string) => {
    if (busy) return
    setTicketError(null)
    try {
      await setTicketStatusM.mutateAsync({ id: ticket.id, status })
    } catch (err) {
      setTicketError(errLabel(err))
    }
  }

  const controlAction = async (action: 'warn' | 'suspend') => {
    if (busy) return
    setControlError(null)
    setControlDone(null)
    if (!controlOrgId || !controlReason.trim()) {
      setControlError(t.warnReason)
      return
    }
    try {
      await orgControlM.mutateAsync({
        orgId: controlOrgId,
        action,
        reason: controlReason.trim(),
      })
      setControlDone(action === 'warn' ? t.warnOrg : t.suspendOrg)
      setPendingControl(null)
      setControlReason('')
    } catch (err) {
      setControlError(errLabel(err))
    }
  }

  const createAnnouncement = announcementForm.handleSubmit(async (values) => {
    if (creatingRef.current) return
    creatingRef.current = true
    setAnnouncementError(null)
    try {
      await createAnnouncementM.mutateAsync({
        title: values.title.trim(),
        body: values.body.trim(),
      })
      setShowNewAnnouncement(false)
      setConfirmAnnouncement(false)
      announcementForm.reset()
      toast.success(t.announcementPublished)
    } catch (err) {
      setAnnouncementError(errLabel(err))
    } finally {
      creatingRef.current = false
    }
  })

  const retractAnnouncement = async (ann: { id: string }) => {
    if (busy) return
    setAnnouncementError(null)
    try {
      await retractAnnouncementM.mutateAsync(ann.id)
    } catch (err) {
      setAnnouncementError(errLabel(err))
    }
  }

  const saveEdit = async () => {
    if (!editing) return
    setSaveError(null)
    try {
      await saveSubscriptionM.mutateAsync({
        orgId: editing.organization_id,
        planId: editPlanId || undefined,
        status: editStatus || undefined,
      })
      setEditing(null)
      toast.success(t.subscriptionSaved)
    } catch (err) {
      setSaveError(errLabel(err))
    }
  }

  // Phase 22B (white label): the super admin hides / shows an
  // org's public landing page. The org's own students can still
  // sign in — only the public page goes away.
  const toggleLanding = async (row: PlatformOrgRow) => {
    if (busy) return
    setSaveError(null)
    try {
      await updateIdentityM.mutateAsync({
        orgId: row.organization_id,
        body: { landing_public: !row.landing_public },
      })
    } catch (err) {
      setSaveError(errLabel(err))
    }
  }

  const createPlan = planForm.handleSubmit(async (values) => {
    if (creatingRef.current) return
    creatingRef.current = true
    setPlanError(null)
    const toLimit = (v: string) => (v.trim() === '' ? null : Number(v))
    try {
      await createPlanM.mutateAsync({
        name: values.name.trim(),
        slug: values.slug.trim().toLowerCase(),
        description: values.description.trim() || null,
        grade_level: values.grade_level || null,
        price_monthly_piasters: egpToPiasters(Number(values.price_monthly_egp)),
        currency: 'EGP',
        trial_days: Number(values.trial_days),
        max_students: toLimit(values.max_students),
        max_groups: toLimit(values.max_groups),
        max_teachers: toLimit(values.max_teachers),
        max_video_lessons: toLimit(values.max_video_lessons),
        is_default: false,
      })
      setShowNewPlan(false)
      planForm.reset()
      toast.success(t.planSaved)
    } catch (err) {
      setPlanError(errLabel(err))
    } finally {
      creatingRef.current = false
    }
  })

  const setDefaultPlan = async (plan: SubscriptionPlan) => {
    if (busy) return
    try {
      await patchPlanM.mutateAsync({ id: plan.id, body: { is_default: true } })
      toast.success(t.planSaved)
    } catch (err) {
      setPlanError(errLabel(err))
    }
  }

  // Step 5: edit an EXISTING plan's price/trial. PATCH
  // /platform/plans/{id} accepts price_monthly_piasters +
  // trial_days. EGP in the form, piasters only at the API boundary.
  const savePlanEdit = async () => {
    if (busy || !editingPlan) return
    setPlanError(null)
    try {
      await patchPlanM.mutateAsync({
        id: editingPlan.id,
        body: {
          price_monthly_piasters: egpToPiasters(Number(planEdit.price_egp || 0)),
          trial_days: Number(planEdit.trial_days || 0),
        },
      })
      setEditingPlan(null)
      toast.success(t.planSaved)
    } catch (err) {
      setPlanError(errLabel(err))
    }
  }

  const togglePlanActive = async (plan: SubscriptionPlan) => {
    if (busy) return
    try {
      await patchPlanM.mutateAsync({
        id: plan.id,
        body: { is_active: !plan.is_active },
      })
      toast.success(t.planSaved)
    } catch (err) {
      setPlanError(errLabel(err))
    }
  }

  const searchAudit = () => {
    setAuditAction(auditInput.trim())
    setAuditPage(1)
    void invalidatePlatform()
  }

  const pendingTrials = pendingTrialsQ.data?.pending_count ?? pendingTrialsQ.data?.items.length ?? null
  const activePlanPrices = plans.filter((pl) => pl.is_active).map((pl) => Math.round(pl.price_monthly_piasters / 100))
  const priceRange = activePlanPrices.length
    ? `${Math.min(...activePlanPrices).toLocaleString('en-US')}–${Math.max(...activePlanPrices).toLocaleString('en-US')}`
    : '—'
  const systemOk = systemHealth ? systemHealth.database_ok && systemHealth.jobs.failed_count === 0 : null

  return (
    <div>
      {/* Cocktail v8 (owner-approved Dec 15): same language as owner
          home — white bg, giant title, purple ticket, ring, orange
          CTA. Pending trials + system health + plans are real API
          data; a failed section shows its own error + retry below,
          never a silent zero. */}
      <CocktailTitle
        roleChip={t.cocktailPlatformChip}
        titleLead={t.cocktailPlatformTitleLead}
        titleAccent={t.cocktailPlatformTitleAccent}
        subtitle={t.cocktailPlatformSub}
      />
      <SectionState title={t.platformStats} query={statsQ} bare />
      {pendingTrialsQ.isError && pendingTrialsQ.data === undefined && (
        <ErrorBox
          message={errLabel(pendingTrialsQ.error)}
          onRetry={() => void pendingTrialsQ.refetch()}
        />
      )}
      {stats && (
        <>
          <CocktailTicket
            ariaLabel={t.platformStats}
            label={t.cocktailPendingTrials}
            bigValue={pendingTrials === null ? '—' : pendingTrials}
            bigUnit={t.cocktailFreeMonth}
            ring={
              <CocktailRing
                pct={systemOk === null ? null : systemOk ? 100 : 25}
                center={systemOk === null ? '—' : systemOk ? t.cocktailSystemOk : t.cocktailSystemDown}
                caption={t.cocktailSystemHealth}
                tone={systemOk === false ? 'red' : 'green'}
              />
            }
            stats={[
              { value: stats.total_organizations, label: t.cocktailOrgsCount },
              { value: activePlanPrices.length || '—', label: t.cocktailPlansCount },
              { value: priceRange, label: t.cocktailPlanPriceRange },
            ]}
          />
          <CocktailCta href="#trial-applications">{t.cocktailReviewCta}</CocktailCta>
          <p className="mt-4 text-sm text-muted">
            {t.totalStudents}: <bdi>{stats.total_students.toLocaleString('en-US')}</bdi> ·{' '}
            {t.totalGroups}: <bdi>{stats.total_groups.toLocaleString('en-US')}</bdi> ·{' '}
            {t.studentFeesCollectedLabel}:{' '}
            <bdi>{formatMoney(stats.total_payments_received_piasters, lang)}</bdi>
          </p>
        </>
      )}


      {(paymentConfig ||
        paymentConfigQ.isPending ||
        paymentConfigQ.isError ||
        pendingClaimsQ.isError ||
        pendingClaims.length > 0) && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.payConfigTitle}</h2>
          <SectionState title={t.payConfigTitle} query={paymentConfigQ} bare />
          {paymentConfig && (
            <>
          <p className="mb-3 text-sm leading-6 text-muted">{t.payConfigHint}</p>
          <p className="mb-4 font-bold text-text">
            {paymentConfig.ready_to_collect ? t.payConfigReady : t.payConfigNotReady}
          </p>
          <ul className="space-y-3 text-sm">
            {paymentConfig.rails.map((rail) => (
              <li key={rail.method} className="rounded-2xl border border-border p-4">
                <span className="font-bold text-text">
                  {rail.method === 'instapay' ? 'InstaPay' : 'Vodafone Cash'}
                </span>{' '}
                <span className="text-muted">
                  {rail.configured
                    ? `${t.payConfigConfigured}${rail.masked_tail ? ` (${t.payConfigTail}: ${rail.masked_tail})` : ''}${rail.link_configured ? ` · ${t.payConfigLinkSet}` : ''}`
                    : rail.invalid
                      ? t.payConfigInvalid
                      : t.payConfigNotSet}
                </span>
                <span className="mt-1 block break-all text-muted" dir="ltr">
                  {rail.env_vars.join(' / ')}
                </span>
              </li>
            ))}
            <li className="rounded-2xl border border-border p-4">
              <span className="font-bold text-text">{t.payConfigPriceSet}: </span>
              <span className="text-muted">
                {paymentConfig.subscription_price_configured
                  ? paymentConfig.priced_org_wide_plans
                      .map((plan) => `${plan.name} (${formatMoney(plan.price_monthly_piasters, lang)})`)
                      .join(' · ')
                  : t.payConfigPriceMissing}
              </span>
            </li>
          </ul>
          <p className="mt-3 text-sm text-muted">
            {t.waAddonTitle}:{' '}
            {paymentConfig.whatsapp_addon_price_configured &&
            paymentConfig.whatsapp_addon_price_piasters
              ? `${formatMoney(paymentConfig.whatsapp_addon_price_piasters, lang)} / ${paymentConfig.whatsapp_addon_period_days ?? 30} ${t.waAddonDays}`
              : t.waAddonPriceUnconfigured}
          </p>
          {!paymentConfig.card_payments_enabled && (
            <p className="mt-3 text-sm text-muted">{t.payConfigCardOff}</p>
          )}
            </>
          )}
          <h3 className="mb-2 mt-6 font-bold text-text">{t.payClaimsTitle}</h3>
          {claimError && <ErrorBox message={claimError} />}
          {pendingClaimsQ.isError && pendingClaimsQ.data === undefined ? (
            <ErrorBox
              message={errLabel(pendingClaimsQ.error)}
              onRetry={() => void pendingClaimsQ.refetch()}
            />
          ) : pendingClaimsQ.isPending ? (
            <SkeletonRows rows={2} />
          ) : pendingClaims.length === 0 ? (
            <p className="text-sm text-muted">{t.payClaimsEmpty}</p>
          ) : (
            <ul className="space-y-3">
              {pendingClaims.map((claim) => (
                <li key={claim.id} className="rounded-2xl border border-border p-4 text-sm">
                  <p className="font-bold text-text">
                    {claim.organization_name} ·{' '}
                    {claim.kind === 'whatsapp_addon'
                      ? t.subInvoiceKindAddon
                      : t.subInvoiceKindSubscription}{' '}
                    · <bdi>{formatMoney(claim.amount_piasters, lang)}</bdi>
                  </p>
                  <p className="mt-1 break-all text-muted">
                    {claim.claim_method === 'instapay' ? 'InstaPay' : 'Vodafone Cash'}
                    {claim.claim_reference && (
                      <> · <bdi dir="ltr">{claim.claim_reference}</bdi></>
                    )}
                    {' · '}
                    <bdi dir="ltr">{claim.invoice_number}</bdi>
                  </p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <Button
                      type="button"
                      className="min-h-12"
                      disabled={reviewClaimM.isPending}
                      onClick={() => {
                        setClaimError(null)
                        reviewClaimM.mutate(
                          { organizationId: claim.organization_id, invoiceId: claim.id, action: 'confirm' },
                          {
                            onSuccess: () => toast.success(t.payClaimConfirmedToast),
                            onError: (err) => setClaimError(errLabel(err)),
                          },
                        )
                      }}
                    >
                      {t.payClaimConfirm}
                    </Button>
                    <Field label={t.payClaimRejectReason}>
                      <Input
                        value={claimRejectReasons[claim.id] ?? ''}
                        onChange={(e) =>
                          setClaimRejectReasons((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-12"
                      disabled={reviewClaimM.isPending || !(claimRejectReasons[claim.id] ?? '').trim()}
                      onClick={() => {
                        setClaimError(null)
                        reviewClaimM.mutate(
                          {
                            organizationId: claim.organization_id,
                            invoiceId: claim.id,
                            action: 'reject',
                            reason: (claimRejectReasons[claim.id] ?? '').trim(),
                          },
                          {
                            onSuccess: () => toast.success(t.payClaimRejectedToast),
                            onError: (err) => setClaimError(errLabel(err)),
                          },
                        )
                      }}
                    >
                      {t.payClaimReject}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {orgsQ.isError && orgsQ.data !== undefined && (
        <SectionState title={t.organizations} query={orgsQ} />
      )}
      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="font-bold text-text">{t.organizations}</h2>
          <div className="ms-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Input
              aria-label={t.search}
              placeholder={t.search}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full sm:w-44"
            />
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="w-full sm:w-40"
              aria-label={t.orgStatus}
            >
              <option value="">{t.orgStatus}</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {t[STATUS_LABEL[s]] ?? s}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {orgs && orgs.items.length > 0 ? (
          <>
            <DataTable label={t.organizations} minWidthClassName="min-w-[720px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 pe-3 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.plan}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.orgStatus}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.students}</th>
                    {/* Phase 22B: the public landing page switch — the
                        super admin hides an abusive org's page here. */}
                    <th scope="col" className="py-2 pe-3 text-start font-medium">{t.orgPublicPageColumn}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.items.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 text-muted">{planNameLabel(t, row.plan_name)}</td>
                      <td className="py-2 text-muted">
                        {subscriptionStatusLabel(t, row.subscription_status)}
                      </td>
                      <td className="py-2 pe-3 text-muted text-start">
                        {row.students_count}
                      </td>
                      <td className="py-2 pe-3">
                        <Button
                          variant="secondary"
                          className="whitespace-nowrap"
                          aria-pressed={row.landing_public}
                          title={t.orgPublicPageToggleTitle}
                          onClick={() => void toggleLanding(row)}
                        >
                          {row.landing_public
                            ? t.orgLandingVisible
                            : t.orgLandingHidden}
                        </Button>
                      </td>
                      <td className="py-2">
                        <Button variant="secondary" onClick={() => void openEdit(row)}>
                          {t.edit}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
            </DataTable>
            <Pagination page={orgs.page} perPage={orgs.per_page} total={orgs.total} onPage={setPage} />
          </>
        ) : (
          <EmptyState
            message={
              search || statusFilter
                ? t.noOrgMatchesSearch
                : undefined
            }
          />
        )}
      </Card>

      {editing && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 break-words font-bold text-text">
            {t.subscriptionFor} — {editing.name}
          </h2>
          {saveError && <ErrorBox message={saveError} />}
          {editSubQ.isPending && (
            <SkeletonRows rows={2} />
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t.changePlan}>
              <Select value={editPlanId} onChange={(e) => setEditPlanId(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatMoney(p.price_monthly_piasters, lang)})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.changeStatus}>
              <Select value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {t[STATUS_LABEL[s]] ?? s}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button onClick={() => void saveEdit()} disabled={saving || editSubQ.isPending || editSubQ.isError}>
              {t.save}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t.cancel}
            </Button>
          </div>
          <div className="mt-6 border-t border-border pt-4">
            <h3 className="mb-1 font-bold text-text">{t.customPricing}</h3>
            <p className="mb-4 text-sm text-muted">{t.clearOverrideHint}</p>
            {pricingError && <ErrorBox message={pricingError} />}
            {editPricingQ.isError && (
              <ErrorBox
                message={errLabel(editPricingQ.error)}
                onRetry={() => void editPricingQ.refetch()}
              />
            )}
            {editPricingQ.isPending && <SkeletonRows rows={2} />}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label={t.pricePrep1Egp}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={priceEgp.prep1}
                  onChange={(e) => setPriceEgp({ ...priceEgp, prep1: e.target.value })}
                />
              </Field>
              <Field label={t.pricePrep2Egp}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={priceEgp.prep2}
                  onChange={(e) => setPriceEgp({ ...priceEgp, prep2: e.target.value })}
                />
              </Field>
              <Field label={t.pricePrep3Egp}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={priceEgp.prep3}
                  onChange={(e) => setPriceEgp({ ...priceEgp, prep3: e.target.value })}
                />
              </Field>
            </div>
            {pricing && (
              <p className="mt-2 text-sm text-muted">
                <bdi>{formatMoney(pricing.prices.prep1?.effective_piasters ?? 0, lang)}</bdi>
                {' / '}
                <bdi>{formatMoney(pricing.prices.prep2?.effective_piasters ?? 0, lang)}</bdi>
                {' / '}
                <bdi>{formatMoney(pricing.prices.prep3?.effective_piasters ?? 0, lang)}</bdi>
              </p>
            )}
            <div className="mt-4">
              <Button variant="secondary" disabled={busy || editPricingQ.isPending || editPricingQ.isError} onClick={() => void savePricing()}>
                {t.savePricing}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {plansQ.isError && plansQ.data !== undefined && (
        <SectionState title={t.plans} query={plansQ} />
      )}
      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold text-text">{t.plans}</h2>
          <Button variant="secondary" onClick={() => setShowNewPlan((v) => !v)}>
            {t.createPlan}
          </Button>
        </div>
        {planError && <ErrorBox message={planError} />}
        {showNewPlan && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              void createPlan()
            }}
            className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2"
          >
            <Field label={t.planName} error={planForm.formState.errors.name?.message}>
              <Input {...planForm.register('name')} />
            </Field>
            <Field label={t.planSlug} error={planForm.formState.errors.slug?.message}>
              <Input {...planForm.register('slug')} dir="ltr" className="ltr text-left" />
            </Field>
            <Field label={t.planDescription}>
              <Input {...planForm.register('description')} />
            </Field>
            <Field label={t.planGrade}>
              <Select {...planForm.register('grade_level')}>
                <option value="">{t.gradeNone}</option>
                <option value="prep1">{t.gradePrep1}</option>
                <option value="prep2">{t.gradePrep2}</option>
                <option value="prep3">{t.gradePrep3}</option>
              </Select>
            </Field>
            <Field label={t.priceMonthlyEgp} error={planForm.formState.errors.price_monthly_egp?.message}>
              <Input type="number" min={0} step="0.01" inputMode="decimal" {...planForm.register('price_monthly_egp')} />
            </Field>
            <Field label={t.trialDays} error={planForm.formState.errors.trial_days?.message}>
              <Input type="number" min={0} inputMode="numeric" {...planForm.register('trial_days')} />
            </Field>
            <Field label={t.studentsLimitHint}>
              <Input type="number" min={0} inputMode="numeric" {...planForm.register('max_students')} />
            </Field>
            <div className="sm:col-span-2">
              <Button
                type="submit"
                loading={createPlanM.isPending}
                disabled={busy || !newPlan.name || !newPlan.slug}
              >
                {t.savePlan}
              </Button>
            </div>
          </form>
        )}
        {plans.length > 0 ? (
          <DataTable label={t.plans} minWidthClassName="min-w-[760px]">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t.planName}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.planGrade}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.priceMonthly}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.trialDays}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.limits}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id} className="border-b border-border">
                    <td className="py-2 font-medium text-text">
                      {p.name}
                      {p.is_default && (
                        <span className="ms-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-soft-text">
                          {t.planDefault}
                        </span>
                      )}
                      {!p.is_active && (
                        <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">
                          {t.statusSuspended}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-muted">
{gradeLabel(t, p.grade_level)}
                    </td>
                    <td className="py-2 text-muted"><bdi>{formatMoney(p.price_monthly_piasters, lang)}</bdi></td>
                    <td className="py-2 text-start text-muted">
                      {p.trial_days}
                    </td>
                    <td className="py-2 text-start text-muted">
                      {p.max_students ?? '∞'} / {p.max_groups ?? '∞'} / {p.max_teachers ?? '∞'} /{' '}
                      {p.max_video_lessons ?? '∞'}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditingPlan(p)
                            setPlanEdit({
                              price_egp: String(piastersToEgp(p.price_monthly_piasters)),
                              trial_days: String(p.trial_days),
                            })
                          }}
                        >
                          {t.editPrice}
                        </Button>
                        {!p.is_default && (
                          <Button variant="secondary" onClick={() => void setDefaultPlan(p)}>
                            {t.planDefault}
                          </Button>
                        )}
                        <Button variant="secondary" onClick={() => void togglePlanActive(p)}>
                          {p.is_active ? t.deactivate : t.activate}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTable>
        ) : (
          <EmptyState message={t.noPlans} />
        )}
        {editingPlan && (
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2">
            <p className="font-bold text-text sm:col-span-2">
              {t.edit} — {editingPlan.name}
            </p>
            <Field label={t.priceMonthlyEgp}>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={planEdit.price_egp}
                onChange={(e) => setPlanEdit({ ...planEdit, price_egp: e.target.value })}
              />
            </Field>
            <Field label={t.trialDays}>
              <Input
                type="number"
                min={0}
                value={planEdit.trial_days}
                onChange={(e) => setPlanEdit({ ...planEdit, trial_days: e.target.value })}
              />
            </Field>
            <div className="flex gap-2 sm:col-span-2">
              <Button onClick={() => void savePlanEdit()}>{t.save}</Button>
              <Button variant="secondary" onClick={() => setEditingPlan(null)}>
                {t.cancel}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Phase 22A — Super Admin command center. Every section below
          is independent: a failed section shows its own error +
          retry (SectionState) instead of breaking — or silently
          vanishing from — the page. */}
      <SectionState title={t.money} query={moneyQ} />
      {money && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.money}</h2>
          <p className="mb-4 text-sm text-muted">
            {t.platformRevenueHint}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={t.mrr} value={formatMoney(money.platform_saas_mrr_piasters ?? money.mrr_piasters, lang)} />
            <Stat
              label={t.paidOrganizations}
              value={`${money.paid_organizations} / ${money.total_organizations}`}
            />
            <Stat label={t.trialOrganizations} value={String(money.trial_organizations)} />
            <Stat
              label={t.conversionRate}
              value={
                money.trial_to_paid_conversion_status === 'no_trial_ended_yet' ||
                money.trial_to_paid_conversion_rate === null ||
                money.trial_to_paid_conversion_rate === undefined
                  ? t.conversionNoTrialsYet
                  : formatPercent(money.trial_to_paid_conversion_rate, lang)
              }
              sub={
                money.trial_ended_organizations !== undefined
                  ? fmt(t.conversionOfEnded, {
                      converted: money.converted_organizations ?? 0,
                      ended: money.trial_ended_organizations,
                    })
                  : undefined
              }
            />
            {money.student_fees_collected_piasters !== undefined && (
              <Stat
                label={t.studentFeesCollectedLabel}
                value={formatMoney(money.student_fees_collected_piasters, lang)}
                sub={t.studentFeesCollectedHint}
              />
            )}
            <Stat
              label={t.churn30d}
              value={`${money.churned_last_30d}${money.churn_rate_30d === null ? '' : ` (${formatPercent(money.churn_rate_30d, lang)})`}`}
            />
          </div>
          {money.top_paying_organizations.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-bold text-text">{t.topPayingOrganizations}</h3>
              <DataTable label={t.topPayingOrganizations} minWidthClassName="">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                      <th scope="col" className="py-2 text-start font-medium">{t.monthlyAmount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {money.top_paying_organizations.map((row) => (
                      <tr key={row.organization_id} className="border-b border-border">
                        <td className="py-2 font-medium text-text">{row.name}</td>
                        <td className="py-2 text-muted"><bdi>{formatMoney(row.monthly_piasters, lang)}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
            </>
          )}
        </Card>
      )}

      <SectionState title={t.orgHealth} query={orgHealthQ} />
      {orgHealth && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.orgHealth}</h2>
          <p className="mb-4 text-sm text-muted">{t.healthScoreHint}</p>
          <DataTable label={t.orgHealth} minWidthClassName="min-w-[640px]">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.healthScore}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.orgStatus}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.students}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t.lastActivity}</th>
                </tr>
              </thead>
              <tbody>
                {healthPager.pageItems.map((row) => (
                  <tr key={row.organization_id} className="border-b border-border">
                    <td className="py-2 font-medium text-text">{row.name}</td>
                    <td className="py-2 pe-3 text-muted text-start whitespace-nowrap">
                      <span>{row.health_score}</span> <span className="text-faint">/ 100</span>
                    </td>
                    <td className="py-2 text-muted">
                      {HEALTH_LABEL[row.status] ? t[HEALTH_LABEL[row.status]] : '—'}
                    </td>
                    <td className="py-2 text-start text-muted">
                      {row.students_count}
                    </td>
                    <td className="py-2 text-muted">
                      {row.last_activity_at ? fmtDate(row.last_activity_at, lang) : t.never}
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTable>
          {healthPager.total > healthPager.perPage && (
            <Pagination page={healthPager.page} perPage={healthPager.perPage} total={healthPager.total} onPage={healthPager.setPage} />
          )}
        </Card>
      )}

      {(churn || funnel || churnQ.isPending || churnQ.isError || funnelQ.isPending || funnelQ.isError) && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.churnPrediction}</h2>
          <SectionState title={t.churnPrediction} query={churnQ} bare />
          {churn && churn.length > 0 ? (
            <>
              <DataTable label={t.churnPrediction} minWidthClassName="min-w-[640px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.healthScore}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.churnPrediction}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {churnPager.pageItems.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 pe-3 text-muted text-start whitespace-nowrap">
                        <span>{row.health_score}</span> <span className="text-faint">/ 100</span>
                      </td>
                      <td className="py-2 text-muted">
                        {CHURN_REASON_LABEL[row.reason] ? t[CHURN_REASON_LABEL[row.reason]] : '—'}
                      </td>
                      <td className="py-2 text-muted">
                        {CHURN_ACTION_LABEL[row.suggested_action] ? t[CHURN_ACTION_LABEL[row.suggested_action]] : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              {churnPager.total > churnPager.perPage && (
                <Pagination page={churnPager.page} perPage={churnPager.perPage} total={churnPager.total} onPage={churnPager.setPage} />
              )}
            </>
          ) : churn ? (
            <EmptyState message={t.noAtRisk} />
          ) : null}
          {(funnel || funnelQ.isPending || funnelQ.isError) && (
            <>
              <h3 className="mb-2 mt-6 font-bold text-text">{t.onboardingFunnel}</h3>
              <SectionState title={t.onboardingFunnel} query={funnelQ} bare />
              {funnel && (
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {Object.entries(FUNNEL_STAGE_LABEL).map(([stage, key]) => (
                  <Stat
                    key={stage}
                    label={t[key]}
                    value={String(funnel.stages[stage] ?? 0)}
                  />
                ))}
              </div>
              )}
            </>
          )}
        </Card>
      )}

      <SectionState title={t.starTeachers} query={starsQ} />
      {stars && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.starTeachers}</h2>
          {stars.length > 0 ? (
            <DataTable label={t.starTeachers} minWidthClassName="min-w-[640px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 text-start font-medium">{t.totalTeachers}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.activityScore}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.attendance}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.exams}</th>
                  </tr>
                </thead>
                <tbody>
                  {stars.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.teacher_name}</td>
                      <td className="py-2 text-muted">{row.organization_name}</td>
                      <td className="py-2 text-start text-muted">
                        {row.activity_score}
                      </td>
                      <td className="py-2 text-start text-muted">
                        {row.attendance_marks}
                      </td>
                      <td className="py-2 text-start text-muted">
                        {row.exams_created}
                      </td>
                    </tr>
                  ))}
                </tbody>
            </DataTable>
          ) : (
            <EmptyState message={t.noStars} />
          )}
        </Card>
      )}

      {/* Teacher free-month applications: owner approves/rejects
          by identity (Dec 13) before the support inbox. */}
      <div id="trial-applications"><TrialApplicationsPanel enabled={isSuperAdmin} /></div>

      <SectionState title={t.supportInbox} query={ticketsQ} />
      {tickets !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-text">{t.supportInbox}</h2>
            <Button variant="secondary" onClick={() => setShowNewTicket((v) => !v)}>
              {t.newTicket}
            </Button>
          </div>
          {ticketError && <ErrorBox message={ticketError} />}
          {showNewTicket && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault()
                void createTicket()
              }}
              className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2"
            >
              <Field label={t.organization} error={ticketForm.formState.errors.organization_id?.message}>
                <Select {...ticketForm.register('organization_id')}>
                  <option value="">{t.organization}</option>
                  {(orgs?.items ?? []).map((o) => (
                    <option key={o.organization_id} value={o.organization_id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.ticketSubject} error={ticketForm.formState.errors.subject?.message}>
                <Input {...ticketForm.register('subject')} />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t.ticketNote}>
                  <Input {...ticketForm.register('note')} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  loading={createTicketM.isPending}
                  disabled={busy || !newTicket.organization_id || !newTicket.subject.trim()}
                >
                  {t.save}
                </Button>
              </div>
            </form>
          )}
          {tickets.length > 0 ? (
            <>
              <DataTable label={t.supportInbox} minWidthClassName="min-w-[640px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.ticketSubject}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.ticketStatus}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{ticket.organization_name}</td>
                      <td className="py-2 text-muted">{ticket.subject}</td>
                      <td className="py-2 text-muted">
                        {TICKET_STATUS_LABEL[ticket.status] ? t[TICKET_STATUS_LABEL[ticket.status]] : '—'}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-2">
                          {ticket.status !== 'in_progress' && ticket.status !== 'resolved' && (
                            <Button
                              variant="secondary"
                              onClick={() => void setTicketStatus(ticket, 'in_progress')}
                            >
                              {t.ticketInProgress}
                            </Button>
                          )}
                          {ticket.status !== 'resolved' && (
                            <Button
                              variant="secondary"
                              onClick={() => void setTicketStatus(ticket, 'resolved')}
                            >
                              {t.ticketResolved}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              {ticketsTotal > 20 && (
                <Pagination page={ticketsPage} perPage={20} total={ticketsTotal} onPage={setTicketsPage} />
              )}
            </>
          ) : (
            <EmptyState message={t.noTickets} />
          )}
        </Card>
      )}

      {/* Support grants are their own card: a tickets failure must
          not hide active support access (or the grant/revoke UI). */}
      <Card className="mt-6 p-5">
        <h2 className="mb-1 font-bold text-text">{t.supportGrants}</h2>
        <p className="mb-2 text-sm text-muted">{t.supportGrantHint}</p>
        {grantsQ.isError && grantsQ.data === undefined ? (
          <ErrorBox
            message={errLabel(grantsQ.error)}
            onRetry={() => void grantsQ.refetch()}
          />
        ) : grantsQ.isPending ? (
          <SkeletonRows rows={2} />
        ) : grants && grants.length > 0 ? (
          <ul className="space-y-1 text-sm text-muted">
            {grantsPager.pageItems.map((g) => (
              <li key={`${g.organization_id}-${g.granted_by}`} className="break-words">
                {g.organization_name} — {t.grantedBy} {g.granted_by_name} — {t.supportEndsAt}{' '}
                {g.ends_at ? fmtDate(g.ends_at, lang) : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t.noGrants}</p>
        )}
        {grantsPager.total > grantsPager.perPage && (
          <Pagination page={grantsPager.page} perPage={grantsPager.perPage} total={grantsPager.total} onPage={grantsPager.setPage} />
        )}
        {/* Gap wave: grant/revoke/status UI for /auth/support/*
            (previously grants were list-only). Hidden while the
            grants read is pending/failed: granting support access
            blind, without seeing active grants, is unsafe — the
            error + retry above is the way back. */}
        {grants && (
        <SupportGrantPanel
          organizations={(orgs?.items ?? []).map((o) => ({
            organization_id: o.organization_id,
            name: o.name,
          }))}
          onChanged={() => void invalidatePlatform()}
        />
        )}
      </Card>

      <SectionState title={t.abuseDetection} query={abuseQ} />
      {abuse && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.abuseDetection}</h2>
          <p className="mb-4 text-sm text-muted">{t.abuseFlagsOnlyNote}</p>
          <p className="mb-4 text-sm text-muted">
            {t.loginLockouts24h}: <span className="ltr" dir="ltr">{abuse.login_lockouts_24h}</span>
          </p>
          {abuse.flagged_organizations.length > 0 ? (
            <DataTable label={t.abuseDetection} minWidthClassName="min-w-[520px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.students}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.flaggedOrganizations}</th>
                  </tr>
                </thead>
                <tbody>
                  {abuse.flagged_organizations.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 text-start text-muted">
                        {row.students_count}
                      </td>
                      <td className="py-2 text-muted">
                        {row.reasons.map((r) => (ABUSE_REASON_LABEL[r] ? t[ABUSE_REASON_LABEL[r]] : '—')).join(lang === 'ar' ? '\u060C ' : ', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
            </DataTable>
          ) : (
            <EmptyState message={t.noFlaggedOrgs} />
          )}
          <h3 className="mb-4 mt-6 font-bold text-text">{t.orgControl}</h3>
          {controlError && <ErrorBox message={controlError} />}
          {controlDone && <p className="mb-2 text-sm text-text">{controlDone} ✓</p>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t.organization}>
              <Select
                value={controlOrgId}
                onChange={(e) => setControlOrgId(e.target.value)}
              >
                <option value="">{t.organization}</option>
                {(orgs?.items ?? []).map((o) => (
                  <option key={o.organization_id} value={o.organization_id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.warnReason}>
              <Input
                value={controlReason}
                onChange={(e) => setControlReason(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={!controlOrgId || !controlReason.trim()}
              onClick={() => setPendingControl('warn')}
            >
              {t.warnOrg}
            </Button>
            <Button
              variant="danger"
              disabled={!controlOrgId || !controlReason.trim()}
              onClick={() => setPendingControl('suspend')}
            >
              {t.suspendOrg}
            </Button>
          </div>
          {pendingControl && (
            <div className="mt-3 rounded-xl border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
              <p className="mb-2">
                {fmt(
                  pendingControl === 'warn' ? t.confirmWarnOrg : t.confirmSuspendOrg,
                  {
                    name: (orgs?.items ?? []).find((o) => o.organization_id === controlOrgId)?.name ?? '',
                    reason: controlReason.trim(),
                  },
                )}
              </p>
              <div className="flex gap-2">
                <Button onClick={() => void controlAction(pendingControl)}>
                  {pendingControl === 'warn' ? t.confirmWarnButton : t.confirmSuspendButton}
                </Button>
                <Button variant="secondary" onClick={() => setPendingControl(null)}>
                  {t.cancel}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <SectionState title={t.announcements} query={announcementsQ} />
      {announcements !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-text">{t.announcements}</h2>
            <Button variant="secondary" onClick={() => setShowNewAnnouncement((v) => !v)}>
              {t.newAnnouncement}
            </Button>
          </div>
          {announcementError && <ErrorBox message={announcementError} />}
          {showNewAnnouncement && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault()
                if (busy) return
                if (confirmAnnouncement) void createAnnouncement()
                else if (newAnnouncement.title.trim() && newAnnouncement.body.trim())
                  setConfirmAnnouncement(true)
              }}
              className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4"
            >
              <Field label={t.announcementTitle} error={announcementForm.formState.errors.title?.message}>
                <Input {...announcementForm.register('title')} />
              </Field>
              <Field label={t.announcementBody} error={announcementForm.formState.errors.body?.message}>
                <Input {...announcementForm.register('body')} />
              </Field>
              {confirmAnnouncement ? (
                <div className="rounded-xl border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
                  <p className="mb-2">
                    {t.confirmPublishAnnouncement}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      loading={createAnnouncementM.isPending}
                      disabled={busy}
                    >
                      {t.confirmPublishButton}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setConfirmAnnouncement(false)}
                    >
                      {t.cancel}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    disabled={busy || !newAnnouncement.title.trim() || !newAnnouncement.body.trim()}
                  >
                    {t.publishToAllOrgs}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setShowNewAnnouncement(false)
                      announcementForm.reset()
                    }}
                  >
                    {t.cancel}
                  </Button>
                </div>
              )}
            </form>
          )}
          {announcements.length > 0 ? (
            <ul className="space-y-3">
              {announcementsPager.pageItems.map((ann) => (
                <li key={ann.id} className="border-b border-border pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words font-medium text-text">{ann.title}</span>
                    {!ann.is_active && (
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">
                        {t.statusSuspended}
                      </span>
                    )}
                    {ann.is_active && (
                      <Button variant="secondary" disabled={busy} onClick={() => void retractAnnouncement(ann)}>
                        {t.retract}
                      </Button>
                    )}
                  </div>
                  <p className="break-words text-sm text-muted">{ann.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={t.noAnnouncements} />
          )}
          {announcementsPager.total > announcementsPager.perPage && (
            <Pagination page={announcementsPager.page} perPage={announcementsPager.perPage} total={announcementsPager.total} onPage={announcementsPager.setPage} />
          )}
        </Card>
      )}

      <SectionState title={t.systemHealth} query={systemHealthQ} />
      {systemHealth && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.systemHealth}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label={t.databaseOk}
              value={systemHealth.database_ok ? '✓' : t.databaseDown}
            />
            <Stat label={t.failedJobs} value={String(systemHealth.jobs.failed_count)} />
            <Stat label={t.queuedJobs} value={String(systemHealth.jobs.queued_count)} />
            <Stat label={t.runningJobs} value={String(systemHealth.jobs.running_count)} />
            <Stat
              label={t.storageUsage}
              value={`${formatFileSize(systemHealth.storage.disk_used_bytes, lang)} / ${formatFileSize(systemHealth.storage.disk_total_bytes, lang)}`}
            />
          </div>
          {systemHealth.jobs.failed.length > 0 && (
            <DataTable label={t.failedJobs} minWidthClassName="min-w-[480px]" className="mt-4">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 text-start font-medium">{t.failedJobs}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {systemHealth.jobs.failed.map((job) => (
                    <tr key={job.id} className="border-b border-border">
                      <td className="break-words py-2 pe-3 font-medium text-text">{job.job_name}</td>
                      <td className="break-all py-2 text-muted">{job.error ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
            </DataTable>
          )}
        </Card>
      )}

      <SectionState title={t.auditLogFull} query={auditQ} />
      {auditRows !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="font-bold text-text">{t.auditLogFull}</h2>
            <div className="ms-auto flex w-full flex-wrap gap-2 sm:w-auto">
              <Input
                aria-label={t.auditLog}
                placeholder={t.auditLog}
                value={auditInput}
                onChange={(e) => setAuditInput(e.target.value)}
                className="min-w-0 flex-1 sm:w-44 sm:flex-none"
              />
              <Button variant="secondary" onClick={searchAudit}>
                {t.search}
              </Button>
            </div>
          </div>
          {auditRows.length > 0 ? (
            <>
              <DataTable label={t.auditLogFull} minWidthClassName="min-w-[680px]">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 pe-3 text-start font-medium">{t.organization}</th>
                    <th scope="col" className="py-2 pe-3 text-start font-medium">{t.email}</th>
                    <th scope="col" className="py-2 pe-3 text-start font-medium">{t.auditLog}</th>
                    <th scope="col" className="py-2 text-start font-medium">{t.auditEventTime}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((row) => (
                    <tr key={row.id} className="border-b border-border">
                      <td className="py-2 pe-3 font-medium text-text">
                        {row.organization_name || '—'}
                      </td>
                      <td className="py-2 pe-3 text-muted">
                        <bdi dir="ltr">{row.actor_email ?? ''}</bdi>
                      </td>
                      <td className="py-2 pe-3 text-muted">
                        {AUDIT_ACTION_LABEL[row.action] ? t[AUDIT_ACTION_LABEL[row.action]] : t.auditActionOther}
                      </td>
                      <td className="py-2 text-muted whitespace-nowrap">
                        {formatDateTime(row.created_at, lang === 'en' ? 'en' : 'ar')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              {auditTotal > 20 && (
                <Pagination page={auditPage} perPage={20} total={auditTotal} onPage={setAuditPage} />
              )}
            </>
          ) : (
            <EmptyState
              message={
                auditAction
                  ? t.noAuditMatchesSearch
                  : undefined
              }
            />
          )}
        </Card>
      )}

    </div>
  )
}
