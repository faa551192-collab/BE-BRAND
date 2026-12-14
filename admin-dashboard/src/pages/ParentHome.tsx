import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, ChevronDown, GraduationCap, NotebookPen, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, displayTextLabel, fmt, gradeLabel, useLang } from '../lib/i18n'
import type { Fee, Student } from '../lib/types'
import { formatDate, formatMoney, formatPercent } from '../lib/format'
import { whatsappUrl } from '../lib/whatsapp'
import {
  useChildHomework,
  useChildrenFiles,
  useMyChildren,
  useNextSessionEvent,
  useOrganization,
} from '../lib/queries-student'
import { Button, Card, EmptyState, ErrorBox, HomeSkeleton, PageHeader } from '../components/ui'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'
import { ParentConsentCard } from '../components/Consent'
import { OrgMark } from '../components/OrgIdentityMark'
import {
  identityFromOrg,
  orgHeroIdentity,
  orgNameOrNeutral,
} from '../lib/whiteLabel'

interface ChildGrade {
  id: string
  title: string
  exam_date: string | null
  marks: number
  total_marks: number
  percentage: number | null
}

interface ChildAttendance {
  id: string
  session_date: string
  status: string
  group_name: string | null
}

interface ChildData {
  student: Student
  attendanceRate: number | null
  present: number
  total: number
  average: number | null
  examsTaken: number
  results: ChildGrade[]
  records: ChildAttendance[]
  fees: Fee[]
  feesBalance: number
}

function pct(rate: number | null, lang: 'ar' | 'en'): string {
  return formatPercent(rate, lang)
}


/**
 * Parent home (Phase 12, redesigned): one card per linked child, with
 * that child's attendance rate, grade average, and recent results.
 * Everything comes from the real API, scoped by the backend to the
 * parent's linked children (guardian_links) — a parent never sees
 * another family's children. Phase 13 adds each child's fees (what was
 * paid and what remains) — the owner-approved RBAC rule 4 change.
 * Clicking a child expands their recent results, attendance, and fees.
 *
 * Phase 21B: the expanded card now shows the FULL history from day
 * one — all attendance records, all grades, all fees — in one call
 * per child (GET /teacher/students/{id}/file, attendance_limit=50).
 * Homework still loads lazily below (the file lists only submitted
 * homework, so the full homework list with "not submitted yet" rows
 * still comes from the homework endpoints).
 *
 * Warm-light theme (Dec 13): cream surfaces, peach hero with dark
 * text, purple capsules, pastel progress for each child.
 */
export default function ParentHome() {
  const { org, user } = useAuth()
  const { t, lang } = useLang()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [payFeeId, setPayFeeId] = useState<string | null>(null)

  const orgId = org?.organizationId

  // Only linked children ever come back (backend guardian_links);
  // each child's full-history file is one cached query family.
  const childrenQ = useMyChildren(orgId)
  const filesQ = useChildrenFiles(orgId, childrenQ.data)
  const nextEventQ = useNextSessionEvent(orgId)
  const orgQ = useOrganization(orgId)
  // Expanded child's homework loads lazily (enabled on expand).
  const childHomeworkQ = useChildHomework(orgId, expanded ?? undefined, !!expanded)

  const children: ChildData[] = useMemo(
    () =>
      (filesQ.data ?? []).map(({ student: kid, file }) => {
        const totalMarks = file.exams.reduce((sum, e) => sum + e.total_marks, 0)
        const obtained = file.exams.reduce((sum, e) => sum + e.marks, 0)
        return {
          student: kid,
          attendanceRate:
            file.attendance.rate_pct === null
              ? null
              : file.attendance.rate_pct / 100,
          present: file.attendance.present,
          total: file.attendance.total,
          average:
            totalMarks > 0 ? Math.round((100 * obtained) / totalMarks * 10) / 10 : null,
          examsTaken: file.exams.length,
          results: file.exams.map((e) => ({
            id: e.exam_id,
            title: e.title,
            exam_date: e.exam_date,
            marks: e.marks,
            total_marks: e.total_marks,
            percentage:
              e.total_marks > 0
                ? Math.round((100 * e.marks) / e.total_marks * 10) / 10
                : null,
          })),
          records: file.attendance.recent.map((r, i) => ({
            id: `att-${i}-${r.session_date}`,
            session_date: r.session_date,
            status: r.status,
            group_name: r.group_name,
          })),
          fees: file.fees,
          feesBalance: file.fees.reduce((sum, f) => sum + (f.balance ?? 0), 0),
        }
      }),
    [filesQ.data],
  )
  const nextEvent = nextEventQ.data ?? null
  const orgPhone = orgQ.data?.phone ?? null
  // Identity-leak fix (Dec 14): hero wears the CURRENT org's
  // identity (one source, lib/whiteLabel) — brand org unchanged,
  // another org's parent sees their own teacher, never Mostafa.
  const identity = identityFromOrg(orgQ.data)
  const hero = orgHeroIdentity(identity)
  const orgName = orgNameOrNeutral(identity, t.orgFallbackName)
  const loading = !!orgId && (childrenQ.isPending || (!!childrenQ.data && filesQ.isPending))
  const loadError = childrenQ.isError
    ? childrenQ.error
    : filesQ.isError
      ? filesQ.error
      : null
  const error = loadError
    ? loadError instanceof Error
      ? apiErrorLabel(t, loadError.message)
      : t.unknownError
    : null
  const load = async () => {
    await childrenQ.refetch()
    await filesQ.refetch()
  }

  if (!orgId) {
    return (
      <PageHeader
        title={t.parentHome}
        subtitle={t.noOrgMember}
      />
    )
  }

  if (loading) return <HomeSkeleton />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  return (
    <div className="space-y-6">
      {/* Warm hero: peach card, teacher photo on a light disc */}
      <div className="bb-hero animate-fade-up relative overflow-hidden p-6 sm:p-8">
        {hero.watermarkWord && (
          <span className="cinema-word absolute -bottom-4 start-0 max-w-full truncate whitespace-nowrap text-[84px] leading-none sm:text-[120px]" aria-hidden="true">
            {hero.watermarkWord}
          </span>
        )}
        <div className="relative flex flex-wrap items-center gap-5">
          <OrgMark
            identity={identity}
            className="h-20 w-20 p-1 text-3xl sm:h-24 sm:w-24"
          />
          <div className="min-w-0">
            <h1 className="text-4xl font-black leading-[1.15] text-text sm:text-5xl">
              {t.parentHome}<span className="text-accent" aria-hidden="true">.</span>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
              {fmt(t.parentSubtitle, { name: user?.full_name ?? '', org: orgName })}
            </p>
            {children.length > 0 && (
              <div className="bb-avatars mt-4" aria-hidden="true">
                {children.map((child) => (
                  <span
                    key={child.student.id}
                    className="flex h-11 w-11 items-center justify-center bg-accent text-base font-black text-on-accent"
                  >
                    {child.student.full_name.trim().charAt(0)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Launch blocker: guardian consent per child
          (grant / renew / withdraw from the parent account). */}
      <ParentConsentCard orgId={orgId} />

      {/* Step 5: next session with a REAL date + calendar. */}
      <Card className="animate-fade-up flex flex-wrap items-center gap-3 p-5">
        <CalendarCheck className="h-8 w-8 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold text-text">
            {t.nextSessionTitle}
          </h2>
          <p className="break-words text-sm text-muted">
            {nextEvent
              ? `${nextEvent.title} · ${new Date(`${nextEvent.date}T00:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long' })} ${formatDate(nextEvent.date, lang)}${nextEvent.start_time ? ` · ${nextEvent.start_time.slice(0, 5)}` : ''}`
              : t.noScheduleYetParent}
          </p>
        </div>
        <Link to="/calendar">
          <Button variant="secondary">{t.calendar}</Button>
        </Link>
      </Card>

      {children.length === 0 ? (
        <Card className="p-6">
          <EmptyState message={t.noChildren} />
        </Card>
      ) : (
        <div className="space-y-5">
          {children.map((child, i) => {
            const open = expanded === child.student.id
            const attPct =
              child.attendanceRate === null ? 0 : Math.round(child.attendanceRate * 100)
            const firstUnpaidFee = child.fees.find((f) => f.status !== 'paid')
            return (
              <Card
                key={child.student.id}
                className="animate-fade-up overflow-hidden"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? null : child.student.id)}
                  className="flex min-h-12 w-full flex-wrap items-center gap-4 p-5 text-start transition hover:bg-surface-muted sm:p-6"
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent text-xl font-black text-on-accent ring-2 ring-accent/40">
                    {child.student.full_name.trim().charAt(0)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xl font-extrabold text-text" title={child.student.full_name}>
                      {child.student.full_name}
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-muted">
                      {gradeLabel(t, child.student.grade_level)}
                    </span>
                  </span>
                  <span className="bb-chip flex items-center gap-2 rounded-full bg-accent-soft px-3.5 py-2 text-xs font-bold text-accent-soft-text">
                    <Wallet className="h-4 w-4" />
                    {t.remaining} <bdi>{formatMoney(child.feesBalance, lang)}</bdi>
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 text-faint transition ${open ? 'rotate-180' : ''}`}
                  />
                </button>

                {/* Progress bars: real attendance + average */}
                <div className="space-y-2 px-5 pb-1 sm:px-6">
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span className="w-14 shrink-0 font-medium">{t.attendanceLabel}</span>
                    <div className="bb-progress flex-1" aria-hidden="true">
                      <i style={{ width: `${attPct}%` }} />
                    </div>
                    <span className="w-14 shrink-0 text-end font-bold text-text"><bdi>{pct(child.attendanceRate, lang)}</bdi></span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span className="w-14 shrink-0 font-medium">{t.gradesBar}</span>
                    <div className="bb-progress flex-1" aria-hidden="true">
                      <i style={{ width: `${child.average ?? 0}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-end font-bold text-text ltr" dir="ltr">
                      {formatPercent(child.average === null ? null : child.average / 100, lang)}
                    </span>
                  </div>
                </div>

                {child.feesBalance > 0 && firstUnpaidFee && (
                  <div className="flex px-5 pb-5 pt-3 sm:px-6">
                    <button
                      type="button"
                      className="bb-capsule bb-glow inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-extrabold text-on-accent transition hover:bg-accent-strong"
                      onClick={() => setPayFeeId(firstUnpaidFee.id)}
                    >
                      <Wallet className="h-4 w-4" aria-hidden="true" />
                      {t.payNow}
                    </button>
                  </div>
                )}

                {open && (
                  <div className="mt-4 border-t border-border p-5 sm:p-6">
                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      <div>
                        <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                          <GraduationCap className="h-4 w-4 text-warning" />
                          {fmt(child.examsTaken === 1 ? t.allGradesOne : t.allGradesOther, { count: child.examsTaken })}
                        </h3>
                        {child.results.length === 0 ? (
                          <p className="text-sm text-muted">{t.noGradesYetShort}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {child.results.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between gap-2 text-sm"
                              >
                                <span className="min-w-0 break-words text-text">
                                  {r.title}
                                  {r.exam_date ? ` · ${formatDate(r.exam_date, lang)}` : ''}
                                </span>
                                <span className="shrink-0 font-bold text-text">
                                  <bdi dir="ltr">
                                    {r.marks} / {r.total_marks}
                                    {r.percentage !== null ? ` · ${formatPercent(r.percentage / 100, lang)}` : ''}
                                  </bdi>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                          <CalendarCheck className="h-4 w-4 text-success" />
                          {fmt(t.allAttendance, { present: child.present, total: child.total })}
                        </h3>
                        {child.records.length === 0 ? (
                          <p className="text-sm text-muted">{t.noAttendanceYetShort}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {child.records.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between gap-2 text-sm"
                              >
                                <span className="min-w-0 break-words text-text">
                                  {formatDate(r.session_date, lang)}
                                  {r.group_name ? ` · ${r.group_name}` : ''}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                    r.status === 'present'
                                      ? 'bg-success-soft text-success-soft-text'
                                      : r.status === 'late'
                                        ? 'bg-warning-soft text-warning'
                                        : 'bg-danger-soft text-danger-soft-text'
                                  }`}
                                >
                                  {r.status === 'present'
                                    ? t.statusPresent
                                    : r.status === 'late'
                                      ? t.statusLate
                                      : t.statusAbsent}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                    <div className="mt-5 border-t border-border pt-4">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                        <NotebookPen className="h-4 w-4 text-accent" />
                        {fmt(t.childHomeworkTitle, { name: child.student.full_name })}
                      </h3>
                      {childHomeworkQ.isPending ? (
                        <p role="status" className="text-sm text-muted">{t.loading}</p>
                      ) : childHomeworkQ.isError ? (
                        <ErrorBox message={childHomeworkQ.error instanceof Error ? apiErrorLabel(t, childHomeworkQ.error.message) : t.unknownError} onRetry={() => void childHomeworkQ.refetch()} />
                      ) : (childHomeworkQ.data ?? []).length === 0 ? (
                        <p className="text-sm text-muted">{t.noHomeworkShort}</p>
                      ) : (
                        <ul className="space-y-2.5">
                          {(childHomeworkQ.data ?? []).map(({ hw, sub }) => (
                            <li
                              key={hw.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="text-text">
                                {hw.title}
                                {hw.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(hw.due_date, lang) })}` : ''}
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                  sub?.status === 'graded'
                                    ? 'bg-success-soft text-success-soft-text'
                                    : sub
                                      ? 'bg-warning-soft text-warning'
                                      : 'bg-surface-muted text-muted'
                                }`}
                              >
                                {sub?.status === 'graded'
                                  ? fmt(t.gradedScore, { grade: sub.grade, total: hw.total_marks })
                                  : sub
                                    ? t.submittedPending
                                    : t.notSubmittedYet}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="mt-5 border-t border-border pt-4">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                        <Wallet className="h-4 w-4 text-accent" />
                        {fmt(t.childFeesTitle, { name: child.student.full_name, amount: formatMoney(child.feesBalance, lang) })}
                      </h3>
                      {child.fees.length === 0 ? (
                        <p className="text-sm text-muted">{t.noFeesShort}</p>
                      ) : (
                        <ul className="space-y-2.5">
                          {child.fees.map((f) => (
                            <li
                              key={f.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="min-w-0 break-words text-text">
                                {f.description ? displayTextLabel(t, f.description) : t.feeFallback}
                                {f.due_date ? ` · ${fmt(t.feeDue, { date: formatDate(f.due_date, lang) })}` : ''}
                              </span>
                              <span className="min-w-0 break-words font-bold text-text">
                                <bdi>{formatMoney(f.amount, lang)}</bdi> · {t.paidBare} <bdi>{formatMoney(f.paid, lang)}</bdi> · {t.remainingBare} <bdi>{formatMoney(f.balance, lang)}</bdi>
                              </span>
                              {f.status !== 'paid' && (
                                <span className="flex flex-wrap items-start gap-2">
                                  <button
                                    type="button"
                                    className="bb-capsule bb-glow inline-flex min-h-12 items-center rounded-full bg-accent px-5 py-2 text-sm font-bold text-on-accent transition hover:bg-accent-strong"
                                    onClick={() => setPayFeeId(f.id)}
                                  >
                                    {t.vcPayTitle}
                                  </button>
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {child.feesBalance > 0 && (
                        <div className="mt-4 rounded-[2rem] border border-border bg-surface-muted p-5">
                          <p className="font-bold text-text">
                            {t.howToPayTitle}
                          </p>
                          <p className="mt-1 text-sm text-muted">
                            {fmt(t.howToPayBodyParent, { amount: formatMoney(child.feesBalance, lang) })}
                          </p>
                          {orgPhone &&
                            whatsappUrl(
                              orgPhone,
                              fmt(t.payWhatsappMsgParent, { name: child.student.full_name, amount: formatMoney(child.feesBalance, lang) }),
                            ) && (
                              <a
                                href={
                                  whatsappUrl(
                                    orgPhone,
                                    fmt(t.payWhatsappMsgParent, { name: child.student.full_name, amount: formatMoney(child.feesBalance, lang) }),
                                  ) as string
                                }
                                target="_blank"
                                rel="noreferrer"
                                className="bb-capsule mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-whatsapp px-5 py-2 text-sm font-bold text-on-whatsapp transition hover:brightness-95"
                              >
                                {t.payViaWhatsapp}
                              </a>
                            )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {orgId && (
        <VodafoneCashPayDialog
          orgId={orgId}
          feeId={payFeeId}
          open={payFeeId !== null}
          onClose={() => setPayFeeId(null)}
        />
      )}
      <p className="flex items-center justify-center gap-2 pb-2 text-center text-xs text-faint">
        <Users className="h-4 w-4" />
        {t.parentFooter}
      </p>
    </div>
  )
}
