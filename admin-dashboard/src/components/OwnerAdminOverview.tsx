import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, feeStatusLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import {
  useAttentionItems,
  useDashboardFees,
  useDashboardStudents,
  useDashboardSubscription,
  useWeeklyTrend,
} from '../lib/queries'
import { formatDate, formatMoney, rateFromPercentPoints, widthPercentOfMax } from '../lib/format'
import { cn } from '../lib/utils'
import { Card, EmptyState, ErrorBox, PercentText, SkeletonRows } from './ui'

/**
 * Owner/admin-only sections of the ONE staff home (merged
 * Dashboard + TeacherHome, owner decision Dec 14). Rendered only
 * when canManageOrg, so teacher/assistant never fetch or see
 * amounts here; the hub business card above it is likewise
 * backend-gated (assistants get business: null / null amounts).
 * Duplicated Dashboard sections (money, today, alerts, pending
 * homework) are NOT repeated — TeacherHome already shows them.
 */
function PendingCard({ title, className = '' }: { title: string; className?: string }) {
  const { t } = useLang()
  return (
    <Card className={cn('p-5', className)}>
      <div role="status" aria-busy="true" aria-label={`${title}: ${t.loading}`}>
        <h2 className="mb-3 font-bold text-text">{title}</h2>
        <SkeletonRows rows={2} />
        <span className="sr-only">{t.loading}</span>
      </div>
    </Card>
  )
}

export default function OwnerAdminOverview() {
  const { org, canManageOrg, canManageStudents } = useAuth()
  const { t, lang } = useLang()
  const orgId = canManageOrg ? org?.organizationId : undefined
  const studentsQ = useDashboardStudents(orgId)
  const feesQ = useDashboardFees(orgId)
  const subscriptionQ = useDashboardSubscription(orgId)
  const trendQ = useWeeklyTrend(orgId)
  const attentionQ = useAttentionItems(orgId)
  const students = studentsQ.data ?? null
  const fees = feesQ.data ?? null
  const subscription = subscriptionQ.data ?? null
  const weeklyTrend = trendQ.data ?? null
  const attention = attentionQ.data ?? null
  if (!canManageOrg || !orgId) return null
  const maxIncome = Math.max(
    0,
    ...(weeklyTrend?.weeks.map((w) => w.collected_piasters ?? 0) ?? [0]),
  )
  return (
    <>
      {/* Phase 14: subscription banner — past-due freezes growth,
          suspended/cancelled blocks writes; the backend enforces it. */}
      {subscription && subscription.effective_status === 'past_due' && (
        <Link
          to="/subscription"
          className="mb-4 flex min-h-12 items-center rounded-3xl border border-warning/30 bg-warning-soft p-4 text-sm font-medium text-warning hover:opacity-90"
        >
          {t.pastDueBanner}
        </Link>
      )}
      {subscription && ['suspended', 'cancelled'].includes(subscription.effective_status) && (
        <Link
          to="/subscription"
          className="mb-4 flex min-h-12 items-center rounded-3xl border border-danger/30 bg-danger-soft p-4 text-sm font-medium text-danger-soft-text hover:opacity-90"
        >
          {t.suspendedBanner}
        </Link>
      )}
      {subscription && subscription.effective_status === 'trial' && subscription.trial_days_left !== null && subscription.trial_days_left <= 3 && (
        <Link
          to="/subscription"
          className="mb-4 flex min-h-12 items-center rounded-3xl border border-accent/30 bg-accent-soft p-4 text-sm font-medium text-accent-strong hover:bg-accent-soft"
        >
          {fmt(t.trialEndsSoon, { days: subscription.trial_days_left, dayUnit: subscription.trial_days_left === 1 ? t.dayOne : t.dayOther })}
        </Link>
      )}

      {/* Phase 21B (6): quick-action shortcuts. */}
      {canManageStudents && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.quickActions}</h2>
          <div className="flex flex-wrap gap-2">
            {[
              ['/attendance', t.recordAttendanceBtn],
              ['/exams', t.createExamShort],
              ['/finance', t.addFee],
            ].map(([to, label]) => (
              <Link
                key={to}
                to={to}
                className="bb-capsule bb-chip inline-flex min-h-12 items-center justify-center border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-text hover:bg-surface-muted"
              >
                {label}
              </Link>
            ))}
          </div>
        </Card>
      )}

        {/* Phase 21B (5): attendance rate + income over the last 4
            weeks — plain CSS bars, no chart library. */}
        {trendQ.isPending ? (
          <PendingCard title={t.weeklyTrendTitle} />
        ) : weeklyTrend && (
          <Card className="mt-6 p-5">
            <h2 className="mb-3 font-bold text-text">{t.weeklyTrendTitle}</h2>
            <div className="space-y-3">
              {weeklyTrend.weeks.map((w) => (
                <div key={w.week_start} className="text-sm">
                  <p className="mb-1 text-xs text-muted">
                    {formatDate(w.week_start, lang)} – {formatDate(w.week_end, lang)}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="w-[4.75rem] shrink-0 text-xs text-muted">{t.trendAttendance}</span>
                    <div className="bb-progress min-w-0 flex-1">
                      <i style={{ width: `${w.attendance_rate_pct ?? 0}%` }} />
                    </div>
                    <span className="w-12 shrink-0 text-end text-xs font-bold tabular-nums text-text">
                      <PercentText rate={rateFromPercentPoints(w.attendance_rate_pct)} />
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="w-[4.75rem] shrink-0 text-xs text-muted">{t.trendIncome}</span>
                    <div className="bb-progress min-w-0 flex-1">
                      <i style={{ width: `${widthPercentOfMax(w.collected_piasters ?? 0, maxIncome)}%` }} />
                    </div>
                    <span className="w-20 shrink-0 whitespace-nowrap text-end text-xs font-bold tabular-nums text-text">
                      {formatMoney(w.collected_piasters, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

      {/* Phase 21B (7): top 3 students of the week. */}
      {weeklyTrend && weeklyTrend.top_students.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.topStudentsWeek}</h2>
          <ol className="space-y-2">
            {weeklyTrend.top_students.map((s, i) => (
              <li key={s.student_id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words font-medium text-text">
                  <span className="me-2 font-black text-accent ltr" dir="ltr">{i + 1}.</span>
                  {s.full_name ?? '—'}
                </span>
                <span className="shrink-0 ps-2 text-end text-muted">
                  {t.attendanceLabel} <bdi dir="ltr">{s.attendance_rate_pct}%</bdi>
                  {s.average_percentage !== null ? <> · {t.averageLabel} <bdi dir="ltr">{s.average_percentage}%</bdi></> : ''}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {/* Phase 21B (8): needs your attention — groups with no video,
          students with no fee recorded, ungraded exams. */}
      {attentionQ.isPending ? (
        <PendingCard title={t.attentionTitle} className="mt-6" />
      ) : attention && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.attentionTitle}</h2>
          {attention.groups_without_video.length === 0 &&
          attention.students_without_fees.length === 0 &&
          attention.ungraded_exams.length === 0 ? (
            <EmptyState message={t.noAlerts} />
          ) : (
            <div className="space-y-4">
              {attention.groups_without_video.length > 0 && (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-text">
                    {t.groupsNoVideo} ({attention.groups_without_video.length})
                  </h3>
                  <ul className="divide-y divide-border">
                    {attention.groups_without_video.map((g) => (
                      <li key={g.group_id} className="flex items-center justify-between py-2 text-sm">
                        <span className="min-w-0 break-words text-text">{g.group_name} · {gradeLabel(t, g.grade_level)}</span>
                        <Link to="/lessons" className="inline-flex min-h-12 shrink-0 items-center ps-2 font-semibold text-text underline-offset-4 hover:underline">
                          {t.lessons}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {attention.students_without_fees.length > 0 && (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-text">
                    {t.studentsNoFee} ({attention.students_without_fees.length})
                  </h3>
                  <ul className="divide-y divide-border">
                    {attention.students_without_fees.map((s) => (
                      <li key={s.student_id} className="flex items-center justify-between py-2 text-sm">
                        <span className="min-w-0 break-words text-text">{s.full_name} · {gradeLabel(t, s.grade_level)}</span>
                        <Link to="/finance" className="inline-flex min-h-12 shrink-0 items-center ps-2 font-semibold text-text underline-offset-4 hover:underline">
                          {t.addFee}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {attention.ungraded_exams.length > 0 && (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-text">
                    {t.ungradedExams} ({attention.ungraded_exams.length})
                  </h3>
                  <ul className="divide-y divide-border">
                    {attention.ungraded_exams.map((e) => (
                      <li key={e.exam_id} className="flex items-center justify-between py-2 text-sm">
                        <span className="min-w-0 break-words text-text">
                          {e.title}
                          {e.group_name ? ` · ${e.group_name}` : ''}
                        </span>
                        <Link to="/exams" className="inline-flex min-h-12 shrink-0 items-center ps-2 font-semibold text-text underline-offset-4 hover:underline">
                          {fmt(t.ungradedMissing, { count: e.missing_count })}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-bold text-text">{t.latestStudents}</h2>
            <Link to="/students" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
              {t.viewAll}
            </Link>
          </div>
          {studentsQ.isPending ? (
            <div role="status" aria-busy="true" aria-label={`${t.latestStudents}: ${t.loading}`}>
              <SkeletonRows rows={2} />
              <span className="sr-only">{t.loading}</span>
            </div>
          ) : studentsQ.isError ? (
            <ErrorBox
              message={studentsQ.error instanceof Error ? apiErrorLabel(t, studentsQ.error.message) : t.unknownError}
              onRetry={() => void studentsQ.refetch()}
            />
          ) : students && students.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {students.items.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="min-w-0 break-words font-medium text-text">{s.full_name}</span>
                  <span className="shrink-0 ps-2 text-end text-muted">{gradeLabel(t, s.grade_level)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              message={t.empty}
              action={
                <Link to="/students" className="inline-flex min-h-12 items-center font-semibold text-text underline-offset-4 hover:underline">
                  {t.addStudent}
                </Link>
              }
            />
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-bold text-text">{t.latestFees}</h2>
            <Link to="/finance" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
              {t.viewAll}
            </Link>
          </div>
          {feesQ.isPending ? (
            <div role="status" aria-busy="true" aria-label={`${t.latestFees}: ${t.loading}`}>
              <SkeletonRows rows={2} />
              <span className="sr-only">{t.loading}</span>
            </div>
          ) : feesQ.isError ? (
            <ErrorBox
              message={feesQ.error instanceof Error ? apiErrorLabel(t, feesQ.error.message) : t.unknownError}
              onRetry={() => void feesQ.refetch()}
            />
          ) : fees && fees.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {fees.items.map((f) => (
                <li key={f.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="min-w-0 break-words font-medium text-text">{f.student_name ?? '—'}</span>
                  <span className="shrink-0 ps-2 text-end text-muted">
                    <bdi>{formatMoney(f.amount, lang)}</bdi> · {feeStatusLabel(t, f.status)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={fees ? t.noFeesYet : t.financeOwnerOnly} />
          )}
        </Card>
      </div>
    </>
  )
}
