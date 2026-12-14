/** Phase 23A monthly calendar: sessions, exams, homework due dates,
 * fee due dates in one view (RTL/LTR follows the app language). */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { formatDate, formatDateTime } from '../lib/format'
import { Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Select, Spinner } from '../components/ui'
import { PushOptIn, TodayDigestBanner } from '../components/SmartWidgets'
import type { CalendarEvent } from '../lib/phase23a'
import {
  useCalendarMonth,
  useCreateDelegation,
  useDelegations,
  useOrgMembers,
} from '../lib/queries'
import { useGroupsPicker } from '../lib/queries-students'

const TYPE_STYLE: Record<CalendarEvent['type'], string> = {
  session: 'bg-accent-soft text-accent-soft-text',
  exam: 'bg-danger-soft text-danger-soft-text',
  homework: 'bg-warning-soft text-warning',
  fee: 'bg-success-soft text-success-soft-text',
}

/** Mobile grid markers (Apple/Google Calendar pattern): colored
 * dots only — never event titles in a ~45px cell, which broke
 * Arabic into one letter per line. Full titles live in the
 * selected-day agenda below the grid. */
const TYPE_DOT: Record<CalendarEvent['type'], string> = {
  session: 'bg-accent',
  exam: 'bg-danger',
  homework: 'bg-warning',
  fee: 'bg-success',
}

export default function Calendar() {
  const { org, isStudent, isParent } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  // Day tap: the selected day's full list renders below the grid
  // (cells are too narrow on a phone to read event titles in).
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const [selectedDate, setSelectedDate] = useState(todayIso)
  // I3 slice: cached React Query read — revisiting a month renders
  // instantly, month switches keep the previous grid (no blank shell).
  const calendar = useCalendarMonth(orgId, year, month)
  const events = calendar.data?.events ?? null
  const error = calendar.isError
    ? calendar.error instanceof Error
      ? apiErrorLabel(t, calendar.error.message)
      : t.unknownError
    : null

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const e of events ?? []) map.set(e.date, [...(map.get(e.date) ?? []), e])
    return map
  }, [events])

  const first = new Date(year, month - 1, 1)
  const daysInMonth = new Date(year, month, 0).getDate()
  const leadBlanks = first.getDay() // Sunday-first grid
  const monthName = first.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB',
    { month: 'long', year: 'numeric' })
  const move = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1)
    setYear(d.getFullYear()); setMonth(d.getMonth() + 1)
    // Keep the day list inside the visible month: today when we
    // land back on the current month, else its first day — never
    // a stale date from the previous month reading as "empty".
    const day =
      d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
        ? now.getDate()
        : 1
    setSelectedDate(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    )
  }
  const selectedEvents = byDate.get(selectedDate) ?? []
  const typeLabel = (type: CalendarEvent['type']) =>
    type === 'session' ? t.calendarSession : type === 'exam' ? t.calendarExam
      : type === 'homework' ? t.calendarHomework : t.calendarFee

  if (!orgId) return <PageHeader title={t.calendar} subtitle={t.noOrgMember} />
  return (
    <div>
      <PageHeader title={t.calendar} />
      {!isStudent && !isParent && <TodayDigestBanner orgId={orgId} />}
      <div className="mb-3 flex items-center gap-2">
        {/* RTL: "previous" points right, "next" points left — the
            glyphs flip with the language (flex already mirrors
            which side each button sits on). */}
        <Button type="button" variant="secondary" className="min-w-12" aria-label={t.previous} onClick={() => move(-1)}>
          <span aria-hidden="true">{lang === 'ar' ? '›' : '‹'}</span>
        </Button>
        <span className="flex-1 text-center text-lg font-extrabold text-text">{monthName}</span>
        <Button type="button" variant="secondary" className="min-w-12" aria-label={t.next} onClick={() => move(1)}>
          <span aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
        </Button>
      </div>
      <div className="mb-4 flex flex-wrap gap-2" aria-label={t.calendar}>
        {(['session', 'exam', 'homework', 'fee'] as const).map((type) => (
          <span key={type} className={`rounded-full px-3 py-1.5 text-xs font-semibold leading-5 ${TYPE_STYLE[type]}`}>
            {typeLabel(type)}
          </span>
        ))}
      </div>
      {error ? <ErrorBox message={error} onRetry={() => void calendar.refetch()} />
        : events === null ? <Spinner />
        : (
          <>
          <div className="grid grid-cols-7 gap-0.5" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            {[t.weekday0, t.weekday1, t.weekday2, t.weekday3, t.weekday4, t.weekday5, t.weekday6].map(
              (name) => (
                <p key={name} className="truncate pb-1 text-center text-[11px] font-bold text-muted sm:text-xs">
                  {name}
                </p>
              ),
            )}
            {Array.from({ length: leadBlanks }).map((_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1
              const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
              const dayEvents = byDate.get(iso) ?? []
              const isToday = iso === todayIso
              const isSelected = iso === selectedDate
              return (
                <button
                  key={iso}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={formatDate(iso, lang)}
                  onClick={() => setSelectedDate(iso)}
                  className={`flex min-h-12 flex-col items-center justify-start gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-sm transition active:scale-[0.98] sm:min-h-20 sm:items-stretch sm:p-2 sm:text-start ${
                    isSelected ? 'ring-2 ring-accent' : isToday ? 'ring-1 ring-accent' : ''
                  }`}
                >
                  <span className={`block text-sm font-bold sm:text-xs ${isToday ? 'text-accent' : 'text-text'}`}>
                    {day}
                    <span className="hidden sm:inline">{isToday ? t.calendarTodaySuffix : ''}</span>
                  </span>
                  {/* Mobile: dots + overflow count only. */}
                  {dayEvents.length > 0 && (
                    <span className="flex items-center justify-center gap-1 sm:hidden" aria-hidden="true">
                      {dayEvents.slice(0, 3).map((e, j) => (
                        <span key={j} className={`h-1.5 w-1.5 rounded-full ${TYPE_DOT[e.type]}`} />
                      ))}
                      {dayEvents.length > 3 && (
                        <span className="text-[10px] font-bold leading-none text-muted">+{dayEvents.length - 3}</span>
                      )}
                    </span>
                  )}
                  {/* Desktop: readable event chips. */}
                  {dayEvents.slice(0, 3).map((e, j) => (
                    <span key={j} className={`mt-1 hidden break-words rounded-md px-1.5 py-1 text-xs font-medium leading-5 sm:block ${TYPE_STYLE[e.type]}`}
                      title={`${typeLabel(e.type)}: ${e.title}`}>
                      {e.start_time ? `${e.start_time.slice(0, 5)} ` : ''}{e.title}
                    </span>
                  ))}
                  {dayEvents.length > 3 && (
                    <span className="mt-1 hidden px-1.5 text-xs font-bold text-muted sm:block" dir="ltr">
                      +{dayEvents.length - 3}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {/* Selected day: full readable list, or an honest empty. */}
          <Card className="mt-4 p-4">
            <h2 className="mb-2 font-bold text-text">
              <bdi>{formatDate(selectedDate, lang)}</bdi>
              {selectedDate === todayIso ? t.calendarTodaySuffix : ''}
            </h2>
            {selectedEvents.length === 0 ? (
              <EmptyState message={t.empty} />
            ) : (
              <ul className="divide-y divide-border">
                {selectedEvents.map((e, j) => (
                  <li key={j} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold leading-5 ${TYPE_STYLE[e.type]}`}>
                      {typeLabel(e.type)}
                    </span>
                    {e.start_time ? (
                      <span className="font-semibold text-muted ltr" dir="ltr">
                        {e.start_time.slice(0, 5)}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 break-words font-medium text-text">{e.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          </>
        )}
      <div className={`mt-4 grid gap-4 ${!isStudent && !isParent ? 'md:grid-cols-2' : ''}`}>
        <PushOptIn orgId={orgId} />
        {!isStudent && !isParent && <SubstituteSection orgId={orgId} />}
      </div>
    </div>
  )
}

function SubstituteSection({ orgId }: { orgId: string }) {
  const { t, lang } = useLang()
  const [groupId, setGroupId] = useState('')
  const [subId, setSubId] = useState('')
  const [starts, setStarts] = useState('')
  const [ends, setEnds] = useState('')
  // I3 slice: each list is its own cached query — one failing endpoint
  // never blanks the others (Step 5 allSettled behaviour, structural).
  const delegationsQuery = useDelegations(orgId)
  const groupsQuery = useGroupsPicker(orgId)
  const membersQuery = useOrgMembers(orgId)
  const createDelegation = useCreateDelegation(orgId)
  const delegations = delegationsQuery.data ?? []
  const groups = groupsQuery.data ?? []
  const members = (membersQuery.data ?? []).filter(
    (x) => x.role === 'TEACHER' || x.role === 'ASSISTANT',
  )
  const busy = createDelegation.isPending
  const invalidRange = !!starts && !!ends && new Date(ends) <= new Date(starts)
  const create = async () => {
    if (busy || invalidRange) return
    try {
      await createDelegation.mutateAsync({
        group_id: groupId,
        substitute_user_id: subId,
        starts_at: new Date(starts).toISOString(),
        ends_at: new Date(ends).toISOString(),
      })
      toast.success(t.substitute)
      setGroupId('')
      setSubId('')
      setStarts('')
      setEnds('')
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-bold">{t.substitute}</h2>
      <div className="space-y-2">
        <Field label={t.groups}>
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">—</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </Field>
        <Field label={t.substitute}>
          <Select value={subId} onChange={(e) => setSubId(e.target.value)}>
            <option value="">—</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.full_name ?? m.email ?? '—'}</option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label={t.substituteFrom}>
            <Input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} />
          </Field>
          <Field label={t.substituteTo}>
            <Input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </Field>
        </div>
        <Button disabled={busy || !groupId || !subId || !starts || !ends || invalidRange} onClick={() => void create()}>
          {t.substitute}
        </Button>
        {delegationsQuery.isError ? (
          <ErrorBox
            message={
              delegationsQuery.error instanceof Error
                ? apiErrorLabel(t, delegationsQuery.error.message)
                : t.unknownError
            }
            onRetry={() => void delegationsQuery.refetch()}
          />
        ) : delegationsQuery.isPending ? (
          <Spinner />
        ) : delegations.length === 0 ? (
          <p className="text-sm text-muted">{t.empty}</p>
        ) : (
          delegations.map((d) => (
            <p key={d.id} className="break-words text-sm text-text">
              <bdi>{d.group_name}</bdi>
              {' · '}<bdi>{d.substitute_name}</bdi>
              {' · '}{d.active ? t.statusActive : t.inactive}
              <span className="block text-xs text-muted">
                <bdi>{formatDateTime(d.starts_at, lang)}</bdi>
                {' – '}<bdi>{formatDateTime(d.ends_at, lang)}</bdi>
              </span>
            </p>
          ))
        )}
      </div>
    </Card>
  )
}
