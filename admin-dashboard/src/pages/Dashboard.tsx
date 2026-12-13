import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, feeStatusLabel, fmt, roleLabel, useLang, gradeLabel } from '../lib/i18n'
import {
  useAttentionItems,
  useDashboardArrears,
  useDashboardFees,
  useDashboardStudents,
  useDashboardSubscription,
  useTeacherHub,
  useWeeklyTrend,
} from '../lib/queries'
import { formatDate, formatMoney } from '../lib/format'
import {
  Card,
  EmptyState,
  ErrorBox,
  PageHeader,
  PercentText,
  SkeletonRows,
  Stat,
} from '../components/ui'

/**
 * Owner/admin dashboard (Phase 21B additions reuse the Teacher Hub
 * instead of duplicating it: money-at-a-glance, today's sessions,
 * quick alerts, pending homework — plus the 4-week chart, the top 3
 * students of the week, the needs-attention list, and quick-action
 * shortcuts. Sections hide when their data is absent (assistants
 * see no money; students/parents never land here). Nothing here is
 * mock data: every number comes from the API.
 */

/** Per-section pending placeholder: a section that is still loading
 *  shows its own skeleton under its own title — it never renders as
 *  a false zero / false empty, and it never blanks the sections
 *  that already loaded. */
function PendingCard({ title, className = '' }: { title: string; className?: string }) {
  const { t } = useLang()
  return (
    <Card className={`p-5 ${className}`}>
      <div role="status" aria-busy="true" aria-label={`${title}: ${t.loading}`}>
        <h2 className="mb-3 font-bold text-text">{title}</h2>
        <SkeletonRows rows={2} />
        <span className="sr-only">{t.loading}</span>
      </div>
    </Card>
  )
}

export default function Dashboard() {
  const { org, canManageStudents } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  // Phase H1: one cached query for the parallel calls — a revisit
  // within 30s renders instantly from cache, no spinner, no refetch.
  // Per-resource hooks: each section loads/fails on its own —
  // one broken endpoint never blanks the whole dashboard.
  const studentsQ = useDashboardStudents(orgId)
  const arrearsQ = useDashboardArrears(orgId)
  const feesQ = useDashboardFees(orgId)
  const subscriptionQ = useDashboardSubscription(orgId)
  const hubQ = useTeacherHub(orgId)
  const trendQ = useWeeklyTrend(orgId)
  const attentionQ = useAttentionItems(orgId)
  const students = studentsQ.data ?? null
  const arrears = arrearsQ.data ?? null
  const fees = feesQ.data ?? null
  const subscription = subscriptionQ.data ?? null
  const hub = hubQ.data ?? null
  const weeklyTrend = trendQ.data ?? null
  const attention = attentionQ.data ?? null
  const business = hub?.business ?? null

  if (!orgId) {
    return (
      <PageHeader
        title={t.dashboard}
        subtitle={t.noOrgMember}
      />
    )
  }

  // No whole-page gate: each section below renders its own
  // pending / error / unavailable state, so a slow or broken
  // endpoint never blanks the rest — and a not-yet-loaded number
  // shows '—', never a false 0. (Optional sections whose query
  // degrades to null on 403 — hub / trend / attention — stay
  // hidden once settled, per the role rules in lib/queries.ts.)

  const maxIncome = Math.max(
    0,
    ...(weeklyTrend?.weeks.map((w) => w.collected_piasters ?? 0) ?? [0]),
  )

  return (
    <div>
      <PageHeader title={t.dashboard} subtitle={t.dashboardSubtitle} />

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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          label={t.students}
          value={students ? String(students.total) : '—'}
          sub={studentsQ.isPending ? t.loading : studentsQ.isError ? t.error : undefined}
        />
        <Stat
          label={t.fees}
          value={fees ? String(fees.total) : '—'}
          sub={
            fees
              ? fmt(t.feesShown, { count: fees.items.length })
              : feesQ.isPending
                ? t.loading
                : feesQ.isError
                  ? t.error
                  : t.financeOwnerOnly
          }
        />
        <Stat
          label={t.arrearsTab}
          value={arrears ? (arrears.total_outstanding != null ? formatMoney(arrears.total_outstanding, lang) : String(arrears.total)) : '—'}
          sub={
            arrears
              ? fmt(t[arrears.total === 1 ? 'arrearsCountOne' : 'arrearsCountOther'], { count: arrears.total })
              : arrearsQ.isPending
                ? t.loading
                : arrearsQ.isError
                  ? t.error
                  : t.notAvailableForRole
          }
        />
        <Stat label={t.yourRoleInOrg} value={org ? roleLabel(t, org.role) : '—'} />
      </div>

      {/* Phase 21B (1): money at a glance — the hub's business
          overview; the full per-group breakdown lives on /teacher. */}
      {hubQ.isPending ? (
        <PendingCard title={t.moneyAtGlance} className="mt-6" />
      ) : business && (
        <Card variant="hero" className="mt-6 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.moneyAtGlance}</h2>
            <Link to="/teacher" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
              {t.viewBusinessOverview}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm text-muted">{t.expectedMoney}</p>
              <p className="text-2xl font-bold text-text text-start">
                <bdi>{formatMoney(business.expected_piasters, lang)}</bdi>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t.collectedMoney}</p>
              <p className="mt-1 inline-flex rounded-full bg-success px-3 py-0.5 text-2xl font-bold text-white dark:text-[#1e1b33]">
                <bdi>{formatMoney(business.collected_piasters, lang)}</bdi>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t.remainingMoney}</p>
              <p className="mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-2xl font-bold text-white">
                <bdi>{formatMoney(business.remaining_piasters, lang)}</bdi>
              </p>
            </div>
          </div>
          <p className="mt-3 text-sm text-muted">
            {t.paidStudentsLabel}: {business.paid_students} · {t.unpaidStudentsLabel}:{' '}
            {business.unpaid_students}
          </p>
        </Card>
      )}

      {/* Phase 21B (6): quick-action shortcuts. */}
      {canManageStudents && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.quickActions}</h2>
          <div className="flex flex-wrap gap-2">
            {[
              ['/students', t.addStudent],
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

      {/* Phase 21B (2)+(3): today's sessions + quick alerts. */}
      {hubQ.isPending ? (
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PendingCard title={t.todaySessionsTitle} />
          <PendingCard title={t.quickAlertsTitle} />
        </div>
      ) : hub && (
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-text">{t.todaySessionsTitle}</h2>
              <Link to="/attendance" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                {t.attendancePageLink}
              </Link>
            </div>
            {hub.today_sessions.length > 0 ? (
              <ul className="divide-y divide-border">
                {hub.today_sessions.map((s, idx) => (
                  <li key={`${s.group_id}-${s.start_time ?? 'unscheduled'}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="font-medium text-text">
                      {s.start_time && (
                        <span className="me-2 text-sm font-semibold text-muted ltr" dir="ltr">
                          {s.start_time}
                          {s.end_time ? ` – ${s.end_time}` : ''}
                        </span>
                      )}
                      {s.name} · {gradeLabel(t, s.grade_level)}
                      {!s.recorded &&
                        hub.today_sessions.findIndex((x) => !x.recorded) === idx && (
                          <span className="ms-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent-strong">
                            {t.nextSessionTitle}
                          </span>
                        )}
                    </span>
                    <span className={s.recorded ? 'font-semibold text-success' : 'font-semibold text-warning'}>
                      {s.recorded ? t.recordedToday : t.notRecordedYet}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState message={t.noSessionsToday} />
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-text">{t.quickAlertsTitle}</h2>
              <Link to="/teacher" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                {t.needsFollowUpTitle}
              </Link>
            </div>
            {hub.alerts.late_payers.length === 0 &&
            hub.alerts.many_absences.length === 0 ? (
              <EmptyState message={t.noAlerts} />
            ) : (
              <ul className="divide-y divide-border">
                {hub.alerts.late_payers.map((a) => (
                  <li key={`late-${a.student_id}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="font-medium text-text">{a.full_name ?? '—'}</span>
                    <span className="text-muted">
                      {t.latePayersTitle}
                      {a.balance_piasters !== undefined ? <> · <bdi>{formatMoney(a.balance_piasters, lang)}</bdi></> : ''}
                    </span>
                  </li>
                ))}
                {hub.alerts.many_absences.map((a) => (
                  <li key={`abs-${a.student_id}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="font-medium text-text">{a.full_name ?? '—'}</span>
                    <span className="text-muted">
                      {t.manyAbsencesTitle}
                      {a.absences_30d !== undefined ? ` · ${fmt(t.absences30d, { count: a.absences_30d })}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Phase 21B (4): pending homework + the 4-week chart. */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {hubQ.isPending ? (
          <PendingCard title={t.pendingHomeworkTitle} />
        ) : hub && (
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-text">{t.pendingHomeworkTitle}</h2>
              <Link to="/homework" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                {t.openHomeworkPage}
              </Link>
            </div>
            {hub.pending_homework.items.length > 0 ? (
              <ul className="divide-y divide-border">
                {hub.pending_homework.items.map((item) => (
                  <li key={item.homework_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="font-medium text-text">{item.title}</span>
                    <span className="text-muted">
                      {fmt(t.pendingHomeworkCount, { count: item.ungraded_count })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState message={t.noPendingHomework} />
            )}
          </Card>
        )}

        {/* Phase 21B (5): attendance rate + income over the last 4
            weeks — plain CSS bars, no chart library. */}
        {trendQ.isPending ? (
          <PendingCard title={t.weeklyTrendTitle} />
        ) : weeklyTrend && (
          <Card className="p-5">
            <h2 className="mb-3 font-bold text-text">{t.weeklyTrendTitle}</h2>
            <div className="space-y-3">
              {weeklyTrend.weeks.map((w) => (
                <div key={w.week_start} className="text-sm">
                  <p className="mb-1 text-xs text-muted">
                    {formatDate(w.week_start, lang)} – {formatDate(w.week_end, lang)}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-xs text-muted">{t.trendAttendance}</span>
                    <div className="bb-progress flex-1">
                      <i style={{ width: `${w.attendance_rate_pct ?? 0}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-end text-xs font-bold text-text">
                      <PercentText rate={w.attendance_rate_pct === null ? null : w.attendance_rate_pct / 100} />
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="w-16 shrink-0 text-xs text-muted">{t.trendIncome}</span>
                    <div className="bb-progress flex-1">
                      <i style={{ width: `${maxIncome > 0 ? ((w.collected_piasters ?? 0) / maxIncome) * 100 : 0}%` }} />
                    </div>
                    <span className="w-16 shrink-0 text-end text-xs font-bold text-text ltr" dir="ltr">
                      {formatMoney(w.collected_piasters, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Phase 21B (7): top 3 students of the week. */}
      {weeklyTrend && weeklyTrend.top_students.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.topStudentsWeek}</h2>
          <ol className="space-y-2">
            {weeklyTrend.top_students.map((s, i) => (
              <li key={s.student_id} className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-text">
                  <span className="me-2 font-black text-accent ltr" dir="ltr">{i + 1}.</span>
                  {s.full_name ?? '—'}
                </span>
                <span className="text-muted">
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
                        <span className="text-text">{g.group_name} · {gradeLabel(t, g.grade_level)}</span>
                        <Link to="/lessons" className="inline-flex min-h-12 items-center font-semibold text-text underline-offset-4 hover:underline">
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
                        <span className="text-text">{s.full_name} · {gradeLabel(t, s.grade_level)}</span>
                        <Link to="/finance" className="inline-flex min-h-12 items-center font-semibold text-text underline-offset-4 hover:underline">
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
                        <span className="text-text">
                          {e.title}
                          {e.group_name ? ` · ${e.group_name}` : ''}
                        </span>
                        <Link to="/exams" className="inline-flex min-h-12 items-center font-semibold text-text underline-offset-4 hover:underline">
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
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.latestStudents}</h2>
            <Link to="/students" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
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
                  <span className="font-medium text-text">{s.full_name}</span>
                  <span className="text-muted">{gradeLabel(t, s.grade_level)}</span>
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
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-text">{t.latestFees}</h2>
            <Link to="/finance" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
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
                  <span className="font-medium text-text">{f.student_name ?? '—'}</span>
                  <span className="text-muted">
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
    </div>
  )
}
