import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { fmt, useLang } from '../lib/i18n'
import { useDashboard } from '../lib/queries'
import { formatEgp } from '../lib/types'
import {
  Card,
  EmptyState,
  ErrorBox,
  PageHeader,
  Skeleton,
  SkeletonRows,
  Stat,
} from '../components/ui'

export default function Dashboard() {
  const { org } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  // Phase H1: one cached query for the four parallel calls — a revisit
  // within 30s renders instantly from cache, no spinner, no refetch.
  const { data, isPending, isError, error, refetch } = useDashboard(orgId)
  const students = data?.students ?? null
  const arrears = data?.arrears ?? null
  const fees = data?.fees ?? null
  const subscription = data?.subscription ?? null

  if (!orgId) {
    return (
      <PageHeader
        title={t.dashboard}
        subtitle={t.noOrgMember}
      />
    )
  }

  // Skeleton instead of a bare spinner: the layout stays put while data loads.
  if (isPending)
    return (
      <div>
        <PageHeader title={t.dashboard} subtitle={t.dashboardSubtitle} />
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
  if (isError)
    return (
      <ErrorBox
        message={error instanceof Error ? error.message : t.unknownError}
        onRetry={() => void refetch()}
      />
    )

  return (
    <div>
      <PageHeader title={t.dashboard} subtitle={t.dashboardSubtitle} />

      {/* Phase 14: subscription banner — past-due freezes growth,
          suspended/cancelled blocks writes; the backend enforces it. */}
      {subscription && subscription.effective_status === 'past_due' && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800 hover:bg-amber-100"
        >
          {t.pastDueBanner}
        </Link>
      )}
      {subscription && ['suspended', 'cancelled'].includes(subscription.effective_status) && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm font-medium text-danger hover:bg-red-100"
        >
          {t.suspendedBanner}
        </Link>
      )}
      {subscription && subscription.effective_status === 'trial' && subscription.trial_days_left !== null && subscription.trial_days_left <= 3 && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-accent/30 bg-accent-soft p-4 text-sm font-medium text-accent-strong hover:bg-accent-soft"
        >
          {fmt(t.trialEndsSoon, { days: subscription.trial_days_left, dayUnit: subscription.trial_days_left === 1 ? t.dayOne : t.dayOther })}
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t.students} value={String(students?.total ?? 0)} />
        <Stat
          label={t.fees}
          value={String(fees?.total ?? 0)}
          sub={fees ? fmt(t.feesShown, { count: fees.items.length }) : undefined}
        />
        <Stat
          label={t.arrearsTab}
          value={arrears ? formatEgp(arrears.total_outstanding, lang) : '—'}
          sub={arrears ? fmt(t[arrears.total === 1 ? 'arrearsCountOne' : 'arrearsCountOther'], { count: arrears.total }) : t.notAvailableForRole}
        />
        <Stat label={t.organization} value={org?.role ?? '—'} sub={t.yourRoleInOrg} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.latestStudents}</h2>
            <Link to="/students" className="text-sm font-medium text-accent hover:underline">
              {t.viewAll}
            </Link>
          </div>
          {students && students.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {students.items.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium text-text">{s.full_name}</span>
                  <span className="text-muted">{s.grade_level}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState />
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.latestFees}</h2>
            <Link to="/finance" className="text-sm font-medium text-accent hover:underline">
              {t.viewAll}
            </Link>
          </div>
          {fees && fees.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {fees.items.map((f) => (
                <li key={f.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium text-text">{f.student_name ?? '—'}</span>
                  <span className="text-muted">
                    {formatEgp(f.amount, lang)} · {f.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={fees ? t.noFeesYet : t.financeOwnerOnly} />
          )}
        </Card>
      </div>
    </div>
  )
}
