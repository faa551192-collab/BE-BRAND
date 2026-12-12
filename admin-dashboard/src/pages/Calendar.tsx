/** Phase 23A monthly calendar: sessions, exams, homework due dates,
 * fee due dates in one view (RTL/LTR follows the app language). */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'
import { api, qs } from '../lib/api'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner } from '../components/ui'
import { PushOptIn, TodayDigestBanner } from '../components/SmartWidgets'
import { fetchCalendar, type CalendarEvent } from '../lib/phase23a'
import type { Group, Page } from '../lib/types'

interface Delegation {
  id: string; group_name: string | null; substitute_name: string | null
  starts_at: string; ends_at: string; active: boolean
}
interface Member { user_id: string; full_name?: string; email?: string; role: string }

const TYPE_STYLE: Record<CalendarEvent['type'], string> = {
  session: 'bg-sky-100 text-sky-900',
  exam: 'bg-red-100 text-red-900',
  homework: 'bg-amber-100 text-amber-900',
  fee: 'bg-emerald-100 text-emerald-900',
}

export default function Calendar() {
  const { org, isStudent, isParent } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [events, setEvents] = useState<CalendarEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!orgId) return
    setError(null)
    try {
      const data = await fetchCalendar(orgId, year, month)
      setEvents(data.events)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }, [orgId, year, month, t.unknownError])
  useEffect(() => { void load() }, [load])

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
  }
  const typeLabel = (type: CalendarEvent['type']) =>
    type === 'session' ? t.calendarSession : type === 'exam' ? t.calendarExam
      : type === 'homework' ? t.calendarHomework : t.calendarFee

  if (!orgId) return <PageHeader title={t.calendar} subtitle={t.noOrgMember} />
  return (
    <div>
      <PageHeader title={t.calendar} />
      {!isStudent && !isParent && <TodayDigestBanner orgId={orgId} />}
      <div className="mb-3 flex items-center gap-2">
        <Button type="button" variant="secondary" aria-label={t.previous} onClick={() => move(-1)}>‹</Button>
        <span className="flex-1 text-center text-lg font-extrabold text-text">{monthName}</span>
        <Button type="button" variant="secondary" aria-label={t.next} onClick={() => move(1)}>›</Button>
      </div>
      <div className="mb-4 flex flex-wrap gap-2" aria-label={t.calendar}>
        {(['session', 'exam', 'homework', 'fee'] as const).map((type) => (
          <span key={type} className={`rounded-full px-3 py-1.5 text-xs font-semibold leading-5 ${TYPE_STYLE[type]}`}>
            {typeLabel(type)}
          </span>
        ))}
      </div>
      {error ? <ErrorBox message={error} onRetry={() => void load()} />
        : events === null ? <Spinner />
        : (
          <div className="grid grid-cols-7 gap-1" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            {[t.weekday0, t.weekday1, t.weekday2, t.weekday3, t.weekday4, t.weekday5, t.weekday6].map(
              (name) => (
                <p key={name} className="pb-1 text-center text-xs font-bold text-muted">
                  {name}
                </p>
              ),
            )}
            {Array.from({ length: leadBlanks }).map((_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1
              const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
              const dayEvents = byDate.get(iso) ?? []
              const isToday =
                year === now.getFullYear() && month === now.getMonth() + 1 && day === now.getDate()
              return (
                <Card
                  key={iso}
                  className={`min-h-20 p-1.5 sm:p-2 ${isToday ? 'ring-2 ring-accent' : ''}`}
                >
                  <p className={`text-xs font-bold ${isToday ? 'text-accent' : ''}`}>
                    {day}
                    {isToday ? t.calendarTodaySuffix : ''}
                  </p>
                  {dayEvents.map((e, j) => (
                    <p key={j} className={`mt-1 break-words rounded-md px-1.5 py-1 text-xs font-medium leading-5 ${TYPE_STYLE[e.type]}`}
                      title={`${typeLabel(e.type)}: ${e.title}`}>
                      {e.start_time ? `${e.start_time.slice(0, 5)} ` : ''}{e.title}
                    </p>
                  ))}
                </Card>
              )
            })}
          </div>
        )}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <PushOptIn orgId={orgId} />
        {!isStudent && !isParent && <SubstituteSection orgId={orgId} />}
      </div>
    </div>
  )
}

function SubstituteSection({ orgId }: { orgId: string }) {
  const { t, lang } = useLang()
  const [busy, setBusy] = useState(false)
  const [delegations, setDelegations] = useState<Delegation[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [groupId, setGroupId] = useState('')
  const [subId, setSubId] = useState('')
  const [starts, setStarts] = useState('')
  const [ends, setEnds] = useState('')
  const load = useCallback(async () => {
    // Step 5: each list loads on its own — previously one failing
    // call (delegations) aborted the rest, leaving the group and
    // substitute dropdowns empty even though groups exist.
    const [d, g, m] = await Promise.allSettled([
      api<Delegation[]>(`/smart/delegations${qs({ organization_id: orgId })}`),
      api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
      api<Page<Member>>(`/organizations/${orgId}/members${qs({ per_page: 100 })}`),
    ])
    if (d.status === 'fulfilled') setDelegations(Array.isArray(d.value) ? d.value : [])
    if (g.status === 'fulfilled') setGroups(g.value.items ?? [])
    if (m.status === 'fulfilled')
      setMembers((m.value.items ?? []).filter((x) => x.role === 'TEACHER' || x.role === 'ASSISTANT'))
  }, [orgId])
  useEffect(() => { void load() }, [load])
  const create = async () => {
    if (busy) return
    if (new Date(ends) <= new Date(starts)) return
    setBusy(true)
    try {
      await api(`/smart/delegations${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          group_id: groupId, substitute_user_id: subId,
          starts_at: new Date(starts).toISOString(), ends_at: new Date(ends).toISOString(),
        },
      })
      toast.success(t.substitute)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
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
        <div className="grid grid-cols-2 gap-2">
          <Field label={t.substituteFrom}>
            <Input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} />
          </Field>
          <Field label={t.substituteTo}>
            <Input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </Field>
        </div>
        <Button disabled={busy || !groupId || !subId || !starts || !ends || new Date(ends) <= new Date(starts)} onClick={() => void create()}>
          {t.substitute}
        </Button>
        {delegations.length === 0 && <p className="text-sm text-faint">{t.empty}</p>}
        {delegations.map((d) => (
          <p key={d.id} className="text-sm">
            {d.group_name} ← {d.substitute_name} ({d.active ? '●' : '○'})
            {' '}{formatDateTime(d.starts_at, lang)} → {formatDateTime(d.ends_at, lang)}
          </p>
        ))}
      </div>
    </Card>
  )
}
