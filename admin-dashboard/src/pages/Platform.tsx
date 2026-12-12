import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, planNameLabel, subscriptionStatusLabel, useLang, gradeLabel, type TranslationKey } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { toast } from 'sonner'
import { formatDateTime } from '../lib/format'
import {
  formatEgp,
  type AbuseFlags,
  type ChurnRow,
  type MoneyOverview,
  type OnboardingFunnel,
  type OrgHealthRow,
  type OrgPricing,
  type Page,
  type PlatformAnnouncement,
  type PlatformAuditLogRow,
  type PlatformOrgRow,
  type PlatformStats,
  type StarTeacherRow,
  type Subscription,
  type SubscriptionPlan,
  type SupportGrant,
  type SupportTicket,
  type SystemHealth,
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
  Spinner,
  Stat,
} from '../components/ui'
import { SupportGrantPanel } from '../components/GapQuickWins'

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
// back to the raw code (honest, never hidden).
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
}

function fmtDate(value: string | null | undefined, lang: string): string {
  if (!value) return ''
  return formatDate(value, lang === 'en' ? 'en' : 'ar')
}

function fmtGb(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`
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
  const [stats, setStats] = useState<PlatformStats | null>(null)
  const [orgs, setOrgs] = useState<Page<PlatformOrgRow> | null>(null)
  const [plans, setPlans] = useState<SubscriptionPlan[]>([])
  // Phase 22A: command-center sections. Each loads independently —
  // a failed section stays hidden instead of breaking the whole
  // page (and the older tests that mock only the three core calls).
  const [money, setMoney] = useState<MoneyOverview | null>(null)
  const [orgHealth, setOrgHealth] = useState<OrgHealthRow[] | null>(null)
  const [churn, setChurn] = useState<ChurnRow[] | null>(null)
  const [funnel, setFunnel] = useState<OnboardingFunnel | null>(null)
  const [stars, setStars] = useState<StarTeacherRow[] | null>(null)
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null)
  const [grants, setGrants] = useState<SupportGrant[] | null>(null)
  const [abuse, setAbuse] = useState<AbuseFlags | null>(null)
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[] | null>(null)
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null)
  const [auditRows, setAuditRows] = useState<PlatformAuditLogRow[] | null>(null)
  const [auditAction, setAuditAction] = useState('')
  const [showNewTicket, setShowNewTicket] = useState(false)
  const [newTicket, setNewTicket] = useState({ organization_id: '', subject: '', note: '' })
  const [ticketError, setTicketError] = useState<string | null>(null)
  const [controlOrgId, setControlOrgId] = useState('')
  const [controlReason, setControlReason] = useState('')
  const [controlError, setControlError] = useState<string | null>(null)
  const [controlDone, setControlDone] = useState<string | null>(null)
  const [showNewAnnouncement, setShowNewAnnouncement] = useState(false)
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', body: '' })
  const [announcementError, setAnnouncementError] = useState<string | null>(null)
  const [pricing, setPricing] = useState<OrgPricing | null>(null)
  const [priceEgp, setPriceEgp] = useState({ prep1: '', prep2: '', prep3: '' })
  const [pricingError, setPricingError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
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
  const firstLoadDone = useRef(false)
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<PlatformOrgRow | null>(null)
  const [editPlanId, setEditPlanId] = useState('')
  const [editStatus, setEditStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showNewPlan, setShowNewPlan] = useState(false)
  const [newPlan, setNewPlan] = useState({
    name: '',
    slug: '',
    description: '',
    grade_level: '',
    // The form works in EGP — a human types "250" meaning 250 جنيه.
    // Convert to integer piasters only at the API boundary (×100);
    // the backend still stores money as integer piasters.
    price_monthly_egp: 0,
    trial_days: 30,
    max_students: '',
    max_groups: '',
    max_teachers: '',
    max_video_lessons: '',
  })
  const [planError, setPlanError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    // Only the very first load shows the full-page spinner; later
    // reloads (search, mutations) keep the page — and the focused
    // search input — mounted.
    if (!firstLoadDone.current) setLoading(true)
    setError(null)
    try {
      // Core three (stats/orgs/plans) must load; the command-center
      // sections are optional — allSettled so one failing section
      // never hides the whole page.
      const core = await Promise.all([
        api<PlatformStats>('/platform/stats'),
        api<Page<PlatformOrgRow>>(
          `/platform/organizations${qs({ status: statusFilter || null, q: search || null, page, per_page: 20 })}`,
        ),
        api<SubscriptionPlan[]>('/platform/plans'),
      ])
      setStats(core[0])
      setOrgs(core[1])
      setPlans(core[2])
      const settled = await Promise.allSettled([
        api<MoneyOverview>('/platform/money'),
        api<OrgHealthRow[]>('/platform/org-health'),
        api<ChurnRow[]>('/platform/churn'),
        api<OnboardingFunnel>('/platform/onboarding'),
        api<StarTeacherRow[]>('/platform/star-teachers'),
        api<{ items: SupportTicket[]; total: number }>('/platform/support/tickets?per_page=20'),
        api<SupportGrant[]>('/platform/support/grants'),
        api<AbuseFlags>('/platform/abuse'),
        api<PlatformAnnouncement[]>('/platform/announcements'),
        api<SystemHealth>('/platform/system-health'),
        api<{ items: PlatformAuditLogRow[]; total: number }>(
          `/platform/audit-logs${qs({ action: auditAction || null, per_page: 20 })}`,
        ),
      ])
      const take = <T,>(i: number, set: (v: T) => void) => {
        const r = settled[i]
        if (r.status === 'fulfilled') set(r.value as T)
      }
      take(0, setMoney)
      take(1, setOrgHealth)
      take(2, setChurn)
      take(3, setFunnel)
      take(4, setStars)
      take(5, (v: { items: SupportTicket[]; total: number }) => setTickets(v.items))
      take(6, setGrants)
      take(7, setAbuse)
      take(8, setAnnouncements)
      take(9, setSystemHealth)
      take(10, (v: { items: PlatformAuditLogRow[]; total: number }) => setAuditRows(v.items))
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      firstLoadDone.current = true
      setLoading(false)
    }
  }, [statusFilter, search, page, auditAction])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(id)
  }, [searchInput])

  useEffect(() => {
    const id = window.setTimeout(() => setAuditAction(auditInput.trim()), 350)
    return () => window.clearTimeout(id)
  }, [auditInput])

  if (!isSuperAdmin) {
    return <PageHeader title={t.platform} subtitle={t.error} />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />

  const openEdit = async (row: PlatformOrgRow) => {
    setEditing(row)
    setSaveError(null)
    setPricing(null)
    setPricingError(null)
    setPriceEgp({ prep1: '', prep2: '', prep3: '' })
    try {
      const [sub, pr] = await Promise.all([
        api<Subscription>(
          `/platform/organizations/${row.organization_id}/subscription`,
        ),
        api<OrgPricing>(`/platform/organizations/${row.organization_id}/pricing`),
      ])
      setEditPlanId(sub.plan_id)
      setEditStatus(sub.status)
      // A malformed pricing payload must never take the whole page
      // down: only store it when it has the expected shape.
      if (pr && typeof pr === 'object' && pr.prices && typeof pr.prices === 'object') {
        setPricing(pr)
        const toEgp = (p: number | null) =>
          p === null ? '' : String(p / 100)
        setPriceEgp({
          prep1: toEgp(pr.prices.prep1?.override_piasters ?? null),
          prep2: toEgp(pr.prices.prep2?.override_piasters ?? null),
          prep3: toEgp(pr.prices.prep3?.override_piasters ?? null),
        })
      }
    } catch (err) {
      setSaveError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  // Phase 22A: per-org price override — the form works in EGP, the
  // API takes integer piasters; blank clears the override back to
  // the platform default. Only grades the admin touched are sent.
  const savePricing = async () => {
    if (busy || !editing) return
    setBusy(true)
    setPricingError(null)
    const toPiasters = (v: string) =>
      v.trim() === '' ? null : Math.round(Number(v) * 100)
    const body: Record<string, number | null> = {}
    const grades = ['prep1', 'prep2', 'prep3'] as const
    for (const g of grades) {
      const raw = priceEgp[g]
      if (raw.trim() === '') {
        // Blank means "clear the override" only when one existed.
        if (pricing?.prices[g]?.override_piasters != null) body[`${g}_piasters`] = null
      } else if (!Number.isFinite(Number(raw)) || Number(raw) <= 0) {
        setPricingError(t.invalidPrice)
        setBusy(false)
        return
      } else {
        body[`${g}_piasters`] = toPiasters(raw)
      }
    }
    try {
      const updated = await api<OrgPricing>(
        `/platform/organizations/${editing.organization_id}/pricing`,
        { method: 'PATCH', body },
      )
      setPricing(updated)
      toast.success(t.pricingSaved)
    } catch (err) {
      setPricingError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const createTicket = async () => {
    if (busy) return
    setBusy(true)
    setTicketError(null)
    try {
      await api<SupportTicket>('/platform/support/tickets', {
        method: 'POST',
        body: {
          organization_id: newTicket.organization_id,
          subject: newTicket.subject.trim(),
          note: newTicket.note.trim() || null,
        },
      })
      setShowNewTicket(false)
      setNewTicket({ organization_id: '', subject: '', note: '' })
      await load()
    } catch (err) {
      setTicketError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const setTicketStatus = async (ticket: SupportTicket, status: string) => {
    if (busy) return
    setBusy(true)
    setTicketError(null)
    try {
      await api<SupportTicket>(`/platform/support/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: { status },
      })
      await load()
    } catch (err) {
      setTicketError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const controlAction = async (action: 'warn' | 'suspend') => {
    if (busy) return
    setBusy(true)
    setControlError(null)
    setControlDone(null)
    if (!controlOrgId || !controlReason.trim()) {
      setControlError(t.warnReason)
      setBusy(false)
      return
    }
    try {
      await api(`/platform/organizations/${controlOrgId}/${action}`, {
        method: 'POST',
        body: { reason: controlReason.trim() },
      })
      setControlDone(
        action === 'warn' ? t.warnOrg : t.suspendOrg,
      )
      setPendingControl(null)
      setControlReason('')
      await load()
    } catch (err) {
      setControlError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const createAnnouncement = async () => {
    if (busy) return
    setBusy(true)
    setAnnouncementError(null)
    try {
      await api<PlatformAnnouncement>('/platform/announcements', {
        method: 'POST',
        body: { title: newAnnouncement.title.trim(), body: newAnnouncement.body.trim() },
      })
      setShowNewAnnouncement(false)
      setConfirmAnnouncement(false)
      setNewAnnouncement({ title: '', body: '' })
      await load()
    } catch (err) {
      setAnnouncementError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const retractAnnouncement = async (ann: PlatformAnnouncement) => {
    if (busy) return
    setBusy(true)
    setAnnouncementError(null)
    try {
      await api<PlatformAnnouncement>(`/platform/announcements/${ann.id}`, {
        method: 'PATCH',
        body: { is_active: false },
      })
      await load()
    } catch (err) {
      setAnnouncementError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async () => {
    if (!editing) return
    setSaving(true)
    setSaveError(null)
    try {
      await api<Subscription>(
        `/platform/organizations/${editing.organization_id}/subscription`,
        {
          method: 'PATCH',
          body: { plan_id: editPlanId || undefined, status: editStatus || undefined },
        },
      )
      setEditing(null)
      await load()
    } catch (err) {
      setSaveError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  // Phase 22B (white label): the super admin hides / shows an
  // org's public landing page. The org's own students can still
  // sign in — only the public page goes away.
  const toggleLanding = async (row: PlatformOrgRow) => {
    if (busy) return
    setBusy(true)
    setSaveError(null)
    try {
      await api(`/organizations/${row.organization_id}/identity`, {
        method: 'PATCH',
        body: { landing_public: !row.landing_public },
      })
      await load()
    } catch (err) {
      setSaveError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const createPlan = async () => {
    if (busy) return
    setBusy(true)
    setPlanError(null)
    const toLimit = (v: string) => (v.trim() === '' ? null : Number(v))
    try {
      await api<SubscriptionPlan>('/platform/plans', {
        method: 'POST',
        body: {
          name: newPlan.name.trim(),
          slug: newPlan.slug.trim().toLowerCase(),
          description: newPlan.description.trim() || null,
          grade_level: newPlan.grade_level || null,
          price_monthly_piasters: Math.round(Number(newPlan.price_monthly_egp) * 100),
          currency: 'EGP',
          trial_days: Number(newPlan.trial_days),
          max_students: toLimit(newPlan.max_students),
          max_groups: toLimit(newPlan.max_groups),
          max_teachers: toLimit(newPlan.max_teachers),
          max_video_lessons: toLimit(newPlan.max_video_lessons),
          is_default: false,
        },
      })
      setShowNewPlan(false)
      setNewPlan({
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
      })
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const setDefaultPlan = async (plan: SubscriptionPlan) => {
    if (busy) return
    setBusy(true)
    try {
      await api<SubscriptionPlan>(`/platform/plans/${plan.id}`, {
        method: 'PATCH',
        body: { is_default: true },
      })
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  // Step 5: edit an EXISTING plan's price/trial. Assumption
  // (stated in the report): PATCH /platform/plans/{id} — already
  // used below for is_default/is_active — accepts
  // price_monthly_piasters + trial_days. EGP in the form,
  // piasters only at the API boundary.
  const savePlanEdit = async () => {
    if (busy) return
    setBusy(true)
    if (!editingPlan) return
    setPlanError(null)
    try {
      await api<SubscriptionPlan>(`/platform/plans/${editingPlan.id}`, {
        method: 'PATCH',
        body: {
          price_monthly_piasters: Math.round(Number(planEdit.price_egp || 0) * 100),
          trial_days: Number(planEdit.trial_days || 0),
        },
      })
      setEditingPlan(null)
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const togglePlanActive = async (plan: SubscriptionPlan) => {
    if (busy) return
    setBusy(true)
    try {
      await api<SubscriptionPlan>(`/platform/plans/${plan.id}`, {
        method: 'PATCH',
        body: { is_active: !plan.is_active },
      })
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader title={t.platform} subtitle={t.platformStats} />

      {stats && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={t.totalOrganizations} value={String(stats.total_organizations)} />
          <Stat label={t.totalStudents} value={String(stats.total_students)} />
          <Stat label={t.totalGroups} value={String(stats.total_groups)} />
          <Stat
            label={t.studentFeesCollectedLabel}
            value={formatEgp(stats.total_payments_received_piasters, lang)}
            sub={t.studentFeesCollectedHint}
          />
        </div>
      )}

      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="font-bold text-text">{t.organizations}</h2>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Input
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 pe-3 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.plan}</th>
                    <th className="py-2 text-start font-medium">{t.orgStatus}</th>
                    <th className="py-2 text-start font-medium">{t.students}</th>
                    {/* Phase 22B: the public landing page switch — the
                        super admin hides an abusive org's page here. */}
                    <th className="py-2 pe-3 text-start font-medium">{t.orgPublicPageColumn}</th>
                    <th className="py-2 text-start font-medium">{t.actions}</th>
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
              </table>
            </div>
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
          <h2 className="mb-4 font-bold text-text">
            {t.subscriptionFor} — {editing.name}
          </h2>
          {saveError && <ErrorBox message={saveError} />}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t.changePlan}>
              <Select value={editPlanId} onChange={(e) => setEditPlanId(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatEgp(p.price_monthly_piasters, lang)})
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
            <Button onClick={() => void saveEdit()} disabled={saving}>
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
              <p className="mt-2 text-sm text-muted ltr" dir="ltr">
                {formatEgp(pricing.prices.prep1?.effective_piasters ?? 0, lang)} /{' '}
                {formatEgp(pricing.prices.prep2?.effective_piasters ?? 0, lang)} /{' '}
                {formatEgp(pricing.prices.prep3?.effective_piasters ?? 0, lang)}
              </p>
            )}
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void savePricing()}>
                {t.savePricing}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card className="mt-6 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-bold text-text">{t.plans}</h2>
          <Button variant="secondary" onClick={() => setShowNewPlan((v) => !v)}>
            {t.createPlan}
          </Button>
        </div>
        {planError && <ErrorBox message={planError} />}
        {showNewPlan && (
          <div className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2">
            <Field label={t.planName}>
              <Input
                value={newPlan.name}
                onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
              />
            </Field>
            <Field label={t.planSlug}>
              <Input
                value={newPlan.slug}
                onChange={(e) => setNewPlan({ ...newPlan, slug: e.target.value })}
              />
            </Field>
            <Field label={t.planDescription}>
              <Input
                value={newPlan.description}
                onChange={(e) => setNewPlan({ ...newPlan, description: e.target.value })}
              />
            </Field>
            <Field label={t.planGrade}>
              <Select
                value={newPlan.grade_level}
                onChange={(e) => setNewPlan({ ...newPlan, grade_level: e.target.value })}
              >
                <option value="">{t.gradeNone}</option>
                <option value="prep1">{t.gradePrep1}</option>
                <option value="prep2">{t.gradePrep2}</option>
                <option value="prep3">{t.gradePrep3}</option>
              </Select>
            </Field>
            <Field label={t.priceMonthlyEgp}>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={newPlan.price_monthly_egp}
                onChange={(e) =>
                  setNewPlan({ ...newPlan, price_monthly_egp: Number(e.target.value) })
                }
              />
            </Field>
            <Field label={t.trialDays}>
              <Input
                type="number"
                min={0}
                value={newPlan.trial_days}
                onChange={(e) => setNewPlan({ ...newPlan, trial_days: Number(e.target.value) })}
              />
            </Field>
            <Field label={t.studentsLimitHint}>
              <Input
                type="number"
                min={0}
                value={newPlan.max_students}
                onChange={(e) => setNewPlan({ ...newPlan, max_students: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <Button onClick={() => void createPlan()} disabled={!newPlan.name || !newPlan.slug}>
                {t.savePlan}
              </Button>
            </div>
          </div>
        )}
        {plans.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th className="py-2 text-start font-medium">{t.planName}</th>
                  <th className="py-2 text-start font-medium">{t.planGrade}</th>
                  <th className="py-2 text-start font-medium">{t.priceMonthly}</th>
                  <th className="py-2 text-start font-medium">{t.trialDays}</th>
                  <th className="py-2 text-start font-medium">{t.limits}</th>
                  <th className="py-2 text-start font-medium">{t.actions}</th>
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
                    <td className="py-2 text-muted"><bdi>{formatEgp(p.price_monthly_piasters, lang)}</bdi></td>
                    <td className="py-2 text-muted ltr" dir="ltr">
                      {p.trial_days}
                    </td>
                    <td className="py-2 text-muted ltr" dir="ltr">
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
                              price_egp: String(p.price_monthly_piasters / 100),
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
            </table>
          </div>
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
          renders only when its endpoint answered; a failed section
          stays hidden instead of breaking the page. */}
      {money && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.money}</h2>
          <p className="mb-4 text-sm text-muted">
            {t.platformRevenueHint}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={t.mrr} value={formatEgp(money.platform_saas_mrr_piasters ?? money.mrr_piasters, lang)} />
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
                  : `${(money.trial_to_paid_conversion_rate * 100).toFixed(1)}%`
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
                value={formatEgp(money.student_fees_collected_piasters, lang)}
                sub={t.studentFeesCollectedHint}
              />
            )}
            <Stat
              label={t.churn30d}
              value={`${money.churned_last_30d}${money.churn_rate_30d === null ? '' : ` (${(money.churn_rate_30d * 100).toFixed(1)}%)`}`}
            />
          </div>
          {money.top_paying_organizations.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-bold text-text">{t.topPayingOrganizations}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="py-2 text-start font-medium">{t.organization}</th>
                      <th className="py-2 text-start font-medium">{t.monthlyAmount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {money.top_paying_organizations.map((row) => (
                      <tr key={row.organization_id} className="border-b border-border">
                        <td className="py-2 font-medium text-text">{row.name}</td>
                        <td className="py-2 text-muted"><bdi>{formatEgp(row.monthly_piasters, lang)}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {orgHealth && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.orgHealth}</h2>
          <p className="mb-4 text-sm text-muted">{t.healthScoreHint}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th className="py-2 text-start font-medium">{t.organization}</th>
                  <th className="py-2 text-start font-medium">{t.healthScore}</th>
                  <th className="py-2 text-start font-medium">{t.orgStatus}</th>
                  <th className="py-2 text-start font-medium">{t.students}</th>
                  <th className="py-2 text-start font-medium">{t.lastActivity}</th>
                </tr>
              </thead>
              <tbody>
                {orgHealth.map((row) => (
                  <tr key={row.organization_id} className="border-b border-border">
                    <td className="py-2 font-medium text-text">{row.name}</td>
                    <td className="py-2 pe-3 text-muted text-start whitespace-nowrap">
                      <span>{row.health_score}</span> <span className="text-faint">/ 100</span>
                    </td>
                    <td className="py-2 text-muted">
                      {t[HEALTH_LABEL[row.status]] ?? row.status}
                    </td>
                    <td className="py-2 text-muted ltr" dir="ltr">
                      {row.students_count}
                    </td>
                    <td className="py-2 text-muted">
                      {row.last_activity_at ? fmtDate(row.last_activity_at, lang) : t.never}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {churn && funnel && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.churnPrediction}</h2>
          {churn.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.healthScore}</th>
                    <th className="py-2 text-start font-medium">{t.churnPrediction}</th>
                    <th className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {churn.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 pe-3 text-muted text-start whitespace-nowrap">
                        <span>{row.health_score}</span> <span className="text-faint">/ 100</span>
                      </td>
                      <td className="py-2 text-muted">
                        {t[CHURN_REASON_LABEL[row.reason]] ?? row.reason}
                      </td>
                      <td className="py-2 text-muted">
                        {t[CHURN_ACTION_LABEL[row.suggested_action]] ?? row.suggested_action}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={t.noAtRisk} />
          )}
          <h3 className="mb-2 mt-6 font-bold text-text">{t.onboardingFunnel}</h3>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Object.entries(FUNNEL_STAGE_LABEL).map(([stage, key]) => (
              <Stat
                key={stage}
                label={t[key] ?? stage}
                value={String(funnel.stages[stage] ?? 0)}
              />
            ))}
          </div>
        </Card>
      )}

      {stars && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.starTeachers}</h2>
          {stars.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.totalTeachers}</th>
                    <th className="py-2 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.activityScore}</th>
                    <th className="py-2 text-start font-medium">{t.attendance}</th>
                    <th className="py-2 text-start font-medium">{t.exams}</th>
                  </tr>
                </thead>
                <tbody>
                  {stars.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.teacher_name}</td>
                      <td className="py-2 text-muted">{row.organization_name}</td>
                      <td className="py-2 text-muted ltr" dir="ltr">
                        {row.activity_score}
                      </td>
                      <td className="py-2 text-muted ltr" dir="ltr">
                        {row.attendance_marks}
                      </td>
                      <td className="py-2 text-muted ltr" dir="ltr">
                        {row.exams_created}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={t.noStars} />
          )}
        </Card>
      )}

      {tickets !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.supportInbox}</h2>
            <Button variant="secondary" onClick={() => setShowNewTicket((v) => !v)}>
              {t.newTicket}
            </Button>
          </div>
          {ticketError && <ErrorBox message={ticketError} />}
          {showNewTicket && (
            <div className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2">
              <Field label={t.organization}>
                <Select
                  value={newTicket.organization_id}
                  onChange={(e) => setNewTicket({ ...newTicket, organization_id: e.target.value })}
                >
                  <option value="">{t.organization}</option>
                  {(orgs?.items ?? []).map((o) => (
                    <option key={o.organization_id} value={o.organization_id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.ticketSubject}>
                <Input
                  value={newTicket.subject}
                  onChange={(e) => setNewTicket({ ...newTicket, subject: e.target.value })}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t.ticketNote}>
                  <Input
                    value={newTicket.note}
                    onChange={(e) => setNewTicket({ ...newTicket, note: e.target.value })}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Button
                  onClick={() => void createTicket()}
                  disabled={!newTicket.organization_id || !newTicket.subject.trim()}
                >
                  {t.save}
                </Button>
              </div>
            </div>
          )}
          {tickets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.ticketSubject}</th>
                    <th className="py-2 text-start font-medium">{t.ticketStatus}</th>
                    <th className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{ticket.organization_name}</td>
                      <td className="py-2 text-muted">{ticket.subject}</td>
                      <td className="py-2 text-muted">
                        {t[TICKET_STATUS_LABEL[ticket.status]] ?? ticket.status}
                      </td>
                      <td className="py-2">
                        <div className="flex gap-2">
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
              </table>
            </div>
          ) : (
            <EmptyState message={t.noTickets} />
          )}
          <h3 className="mb-1 mt-6 font-bold text-text">{t.supportGrants}</h3>
          <p className="mb-2 text-sm text-muted">{t.supportGrantHint}</p>
          {grants && grants.length > 0 ? (
            <ul className="space-y-1 text-sm text-muted">
              {grants.map((g) => (
                <li key={`${g.organization_id}-${g.granted_by}`}>
                  {g.organization_name} — {t.grantedBy} {g.granted_by_name} — {t.supportEndsAt}{' '}
                  {g.ends_at ? fmtDate(g.ends_at, lang) : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t.noGrants}</p>
          )}
          {/* Gap wave: grant/revoke/status UI for /auth/support/*
              (previously grants were list-only). */}
          <SupportGrantPanel
            organizations={(orgs?.items ?? []).map((o) => ({
              organization_id: o.organization_id,
              name: o.name,
            }))}
            onChanged={() => void load()}
          />
        </Card>
      )}

      {abuse && (
        <Card className="mt-6 p-5">
          <h2 className="mb-1 font-bold text-text">{t.abuseDetection}</h2>
          <p className="mb-4 text-sm text-muted">{t.abuseFlagsOnlyNote}</p>
          <p className="mb-4 text-sm text-muted">
            {t.loginLockouts24h}: <span className="ltr" dir="ltr">{abuse.login_lockouts_24h}</span>
          </p>
          {abuse.flagged_organizations.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.students}</th>
                    <th className="py-2 text-start font-medium">{t.flaggedOrganizations}</th>
                  </tr>
                </thead>
                <tbody>
                  {abuse.flagged_organizations.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 text-muted ltr" dir="ltr">
                        {row.students_count}
                      </td>
                      <td className="py-2 text-muted">
                        {row.reasons.map((r) => t[ABUSE_REASON_LABEL[r]] ?? r).join(lang === 'ar' ? '\u060C ' : ', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
              variant="secondary"
              disabled={!controlOrgId || !controlReason.trim()}
              onClick={() => setPendingControl('suspend')}
            >
              {t.suspendOrg}
            </Button>
          </div>
          {pendingControl && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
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

      {announcements !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.announcements}</h2>
            <Button variant="secondary" onClick={() => setShowNewAnnouncement((v) => !v)}>
              {t.newAnnouncement}
            </Button>
          </div>
          {announcementError && <ErrorBox message={announcementError} />}
          {showNewAnnouncement && (
            <div className="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface-muted p-4">
              <Field label={t.announcementTitle}>
                <Input
                  value={newAnnouncement.title}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
                />
              </Field>
              <Field label={t.announcementBody}>
                <Input
                  value={newAnnouncement.body}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, body: e.target.value })}
                />
              </Field>
              {confirmAnnouncement ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="mb-2">
                    {t.confirmPublishAnnouncement}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void createAnnouncement()}>
                      {t.confirmPublishButton}
                    </Button>
                    <Button variant="secondary" onClick={() => setConfirmAnnouncement(false)}>
                      {t.cancel}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => setConfirmAnnouncement(true)}
                    disabled={!newAnnouncement.title.trim() || !newAnnouncement.body.trim()}
                  >
                    {t.publishToAllOrgs}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setShowNewAnnouncement(false)
                      setNewAnnouncement({ title: '', body: '' })
                    }}
                  >
                    {t.cancel}
                  </Button>
                </div>
              )}
            </div>
          )}
          {announcements.length > 0 ? (
            <ul className="space-y-3">
              {announcements.map((ann) => (
                <li key={ann.id} className="border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-text">{ann.title}</span>
                    {!ann.is_active && (
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">
                        {t.statusSuspended}
                      </span>
                    )}
                    {ann.is_active && (
                      <Button variant="secondary" onClick={() => void retractAnnouncement(ann)}>
                        {t.retract}
                      </Button>
                    )}
                  </div>
                  <p className="text-sm text-muted">{ann.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={t.noAnnouncements} />
          )}
        </Card>
      )}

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
              value={`${fmtGb(systemHealth.storage.disk_used_bytes)} / ${fmtGb(systemHealth.storage.disk_total_bytes)}`}
            />
          </div>
          {systemHealth.jobs.failed.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.failedJobs}</th>
                    <th className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {systemHealth.jobs.failed.map((job) => (
                    <tr key={job.id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{job.job_name}</td>
                      <td className="py-2 text-muted">{job.error ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {auditRows !== null && (
        <Card className="mt-6 p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="font-bold text-text">{t.auditLogFull}</h2>
            <div className="ms-auto flex gap-2">
              <Input
                placeholder={t.auditLog}
                value={auditInput}
                onChange={(e) => setAuditInput(e.target.value)}
                className="w-full sm:w-44"
              />
              <Button variant="secondary" onClick={() => void load()}>
                {t.search}
              </Button>
            </div>
          </div>
          {auditRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 pe-3 text-start font-medium">{t.organization}</th>
                    <th className="py-2 pe-3 text-start font-medium">{t.email}</th>
                    <th className="py-2 pe-3 text-start font-medium">{t.auditLog}</th>
                    <th className="py-2 text-start font-medium">{t.auditEventTime}</th>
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
                        {t[AUDIT_ACTION_LABEL[row.action]] ?? row.action}
                      </td>
                      <td className="py-2 text-muted whitespace-nowrap">
                        {formatDateTime(row.created_at, lang === 'en' ? 'en' : 'ar')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
