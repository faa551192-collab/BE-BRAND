import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useLang } from '../lib/i18n'
import {
  formatEgp,
  type Page,
  type PlatformOrgRow,
  type PlatformStats,
  type Subscription,
  type SubscriptionPlan,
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

const STATUS_OPTIONS = ['trial', 'active', 'past_due', 'suspended', 'cancelled']

const STATUS_LABEL: Record<string, string> = {
  trial: 'statusTrial',
  active: 'statusActive',
  past_due: 'statusPastDue',
  suspended: 'statusSuspended',
  cancelled: 'statusCancelled',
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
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

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, o, p] = await Promise.all([
        api<PlatformStats>('/platform/stats'),
        api<Page<PlatformOrgRow>>(
          `/platform/organizations${qs({ status: statusFilter || null, q: search || null, page, per_page: 20 })}`,
        ),
        api<SubscriptionPlan[]>('/platform/plans'),
      ])
      setStats(s)
      setOrgs(o)
      setPlans(p)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, search, page])

  useEffect(() => {
    void load()
  }, [load])

  if (!isSuperAdmin) {
    return <PageHeader title={t.platform} subtitle={t.error} />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />

  const openEdit = async (row: PlatformOrgRow) => {
    setEditing(row)
    setSaveError(null)
    try {
      const sub = await api<Subscription>(
        `/platform/organizations/${row.organization_id}/subscription`,
      )
      setEditPlanId(sub.plan_id)
      setEditStatus(sub.status)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t.unknownError)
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
      setSaveError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  const createPlan = async () => {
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
      setPlanError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const setDefaultPlan = async (plan: SubscriptionPlan) => {
    try {
      await api<SubscriptionPlan>(`/platform/plans/${plan.id}`, {
        method: 'PATCH',
        body: { is_default: true },
      })
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const togglePlanActive = async (plan: SubscriptionPlan) => {
    try {
      await api<SubscriptionPlan>(`/platform/plans/${plan.id}`, {
        method: 'PATCH',
        body: { is_active: !plan.is_active },
      })
      await load()
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : t.unknownError)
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
            label={t.totalPaymentsReceived}
            value={formatEgp(stats.total_payments_received_piasters, lang)}
          />
        </div>
      )}

      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="font-bold text-text">{t.organizations}</h2>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Input
              placeholder={t.search}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="w-44"
            />
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="w-40"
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
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 text-start font-medium">{t.organization}</th>
                    <th className="py-2 text-start font-medium">{t.plan}</th>
                    <th className="py-2 text-start font-medium">{t.orgStatus}</th>
                    <th className="py-2 text-start font-medium">{t.students}</th>
                    <th className="py-2 text-start font-medium">{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.items.map((row) => (
                    <tr key={row.organization_id} className="border-b border-border">
                      <td className="py-2 font-medium text-text">{row.name}</td>
                      <td className="py-2 text-muted">{row.plan_name}</td>
                      <td className="py-2 text-muted">
                        {t[STATUS_LABEL[row.subscription_status]] ?? row.subscription_status}
                      </td>
                      <td className="py-2 text-muted ltr" dir="ltr">
                        {row.students_count}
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
          <EmptyState />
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
                      {p.grade_level === 'prep1'
                        ? t.gradePrep1
                        : p.grade_level === 'prep2'
                          ? t.gradePrep2
                          : p.grade_level === 'prep3'
                            ? t.gradePrep3
                            : t.gradeNone}
                    </td>
                    <td className="py-2 text-muted">{formatEgp(p.price_monthly_piasters, lang)}</td>
                    <td className="py-2 text-muted ltr" dir="ltr">
                      {p.trial_days}
                    </td>
                    <td className="py-2 text-muted ltr" dir="ltr">
                      {p.max_students ?? '∞'} / {p.max_groups ?? '∞'} / {p.max_teachers ?? '∞'} /{' '}
                      {p.max_video_lessons ?? '∞'}
                    </td>
                    <td className="py-2">
                      <div className="flex gap-2">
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
      </Card>
    </div>
  )
}
