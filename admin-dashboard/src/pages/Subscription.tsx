import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { useLang } from '../lib/i18n'
import type { Subscription, UsageEntry } from '../lib/types'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner, Stat } from '../components/ui'

const STATUS_LABEL: Record<string, string> = {
  trial: 'statusTrial',
  active: 'statusActive',
  past_due: 'statusPastDue',
  suspended: 'statusSuspended',
  cancelled: 'statusCancelled',
}

const USAGE_LABELS: Record<string, string> = {
  students: 'الطلاب',
  groups: 'المجموعات',
  teachers: 'المعلمون',
  video_lessons: 'الدروس',
}

function UsageBar({ label, entry }: { label: string; entry: UsageEntry }) {
  const pct =
    entry.limit === null ? null : Math.min(100, Math.round((entry.used / entry.limit) * 100))
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="text-slate-500 ltr" dir="ltr">
          {entry.used} / {entry.limit === null ? '∞' : entry.limit}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${pct !== null && pct >= 100 ? 'bg-rose-500' : 'bg-indigo-600'}`}
          style={{ width: pct === null ? '8%' : `${pct}%` }}
        />
      </div>
    </div>
  )
}

/** Phase 14: the org's own subscription page (OWNER/ADMIN). Reads the
 * real subscription from the backend — plan, effective status, trial
 * countdown, usage against plan limits — and shows the past-due /
 * suspended warnings the backend enforces. Plan changes are done by
 * the platform admin (see the Platform page); this page never invents
 * a price or a checkout. */
export default function Subscription() {
  const { t } = useLang()
  const { org } = useAuth()
  const [sub, setSub] = useState<Subscription | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        const data = await api<Subscription>(`/organizations/${orgId}/subscription`)
        if (!cancelled) setSub(data)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'خطأ غير معروف')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [orgId])

  if (!orgId) {
    return <PageHeader title={t.mySubscription} subtitle={t.noOrganization} />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />
  if (!sub) return <EmptyState />

  const statusKey = STATUS_LABEL[sub.effective_status] ?? 'statusTrial'
  const statusLabel = t[statusKey] ?? sub.effective_status

  return (
    <div>
      <PageHeader title={t.mySubscription} subtitle={t.renewHint} />

      {sub.effective_status === 'past_due' && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {t.pastDueWarning}
        </div>
      )}
      {['suspended', 'cancelled'].includes(sub.effective_status) && (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {t.suspendedWarning}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t.currentPlan} value={sub.plan_name} sub={sub.plan_slug} />
        <Stat label={t.orgStatus} value={statusLabel} sub={sub.status} />
        <Stat
          label={t.trialDaysLeft}
          value={sub.trial_days_left === null ? '—' : String(sub.trial_days_left)}
          sub={sub.trial_ends_at ? sub.trial_ends_at.slice(0, 10) : undefined}
        />
        <Stat label={t.provider} value={sub.provider} />
      </div>

      <Card className="mt-6 p-5">
        <h2 className="mb-4 font-bold text-slate-900">{t.usage}</h2>
        <div className="space-y-4">
          {Object.entries(sub.usage).map(([dimension, entry]) => (
            <UsageBar
              key={dimension}
              label={USAGE_LABELS[dimension] ?? dimension}
              entry={entry}
            />
          ))}
        </div>
      </Card>
    </div>
  )
}
