import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { PageHead, HeroCard, States, DayStrip, Timeline } from '../components/ui'
import { calendarEvents, type CalEvent } from '../lib/endpoints'
import { countLabel, dateLong, enumLabel, eventsAr, type LabelLang } from '../lib/format'
import { useLang } from '../lib/i18n'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { CalendarEnter } from '../motion/domains/calendar/CalendarEnter'
import { CalendarPress } from '../motion/domains/calendar/CalendarPress'
import { CalendarHighlight } from '../motion/domains/calendar/CalendarHighlight'
import { CalendarLoading } from '../motion/domains/calendar/CalendarLoading'
import { CalendarEmpty } from '../motion/domains/calendar/CalendarEmpty'
import { CalendarError } from '../motion/domains/calendar/CalendarError'
import { CalendarIdle } from '../motion/domains/calendar/CalendarIdle'
import { CalendarProgress } from '../motion/domains/calendar/CalendarProgress'
import { ArrowDraw } from '../motion/highlighters/ArrowDraw'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const kindLabel = (kind: string, lang: LabelLang) => enumLabel(kind, lang) || (lang === 'en' ? 'Event' : 'حدث')
/** Calendar: day strip (selected = royal capsule, dot = events)
    over a timeline of the selected day. Month arrows move the strip. */
export function Calendar() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const [day, setDay] = useState(iso(new Date()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const center = useMemo(() => new Date(`${day}T12:00:00`), [day])
  const load = useCallback(async () => {
    if (!orgId) { setLoading(false); return }
    setLoading(true); setError(null)
    try {
      // Load the visible month; strip edges may spill into neighbours.
      const [a, b] = await Promise.all([
        calendarEvents(orgId, center.getFullYear(), center.getMonth() + 1),
        calendarEvents(orgId,
          center.getDate() <= 7
            ? new Date(center.getFullYear(), center.getMonth() - 1, 1).getFullYear()
            : new Date(center.getFullYear(), center.getMonth() + 1, 1).getFullYear(),
          center.getDate() <= 7
            ? new Date(center.getFullYear(), center.getMonth() - 1, 1).getMonth() + 1
            : new Date(center.getFullYear(), center.getMonth() + 1, 1).getMonth() + 1),
      ])
      const seen = new Map([...a, ...b].map(e => [e.id + e.date, e]))
      setEvents([...seen.values()].sort((x, y) => x.date.localeCompare(y.date)))
    } catch (e) { setError(e) }
    finally { setLoading(false) }
  }, [orgId, center])
  useEffect(() => { void load() }, [load])
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(center); d.setDate(d.getDate() - 3 + i); return d
  })
  const marked = new Set(events.map(e => e.date))
  const todays = events.filter(e => e.date === day)
  const upcoming = events.filter(e => e.date > day).slice(0, 5)
  const shift = (n: number) => {
    const d = new Date(center); d.setDate(d.getDate() + n); setDay(iso(d))
  }
  return <CalendarEnter><div>
    <PageHead title="التقويم الدراسي" sub="الحصص والامتحانات والمواعيد في خط واحد"/>
    <CalendarHighlight><HeroCard label={dateLong(center, lang)}
      value={String(todays.length)}>
      <CalendarIdle className="inline-block"><span>{tx('أحداث الشهر:')} {countLabel(events.length, eventsAr, ['No events', '1 event', 'events'], lang)}</span></CalendarIdle>
    </HeroCard></CalendarHighlight>
    <div className="flex items-center gap-2">
      <CalendarPress className="inline-block"><button className="chip !min-h-12" aria-label={tx('الأسبوع السابق')} onClick={() => shift(-7)}><ArrowDraw className="inline-block"><ChevronRight size={20} strokeWidth={1.5} aria-hidden/></ArrowDraw></button></CalendarPress>
      <div className="flex-1 min-w-0">
        <DayStrip days={days} selected={day} onSelect={setDay} marked={marked}/>
      </div>
      <CalendarPress className="inline-block"><button className="chip !min-h-12" aria-label={tx('الأسبوع التالي')} onClick={() => shift(7)}><ArrowDraw className="inline-block"><ChevronLeft size={20} strokeWidth={1.5} aria-hidden/></ArrowDraw></button></CalendarPress>
    </div>
    {/* E2 (Wave 2b eye closure): the empty state is scoped to the
        SELECTED DAY, never "nothing here" while the hero counts
        month events. With upcoming events below, a compact note
        replaces the tall card so the first upcoming item is not
        hidden behind the floating dock. */}
    {!loading && !error && todays.length === 0 && upcoming.length > 0 &&
      <p role="note" className="soft-card px-5 py-4 mb-2 text-center font-bold">
        {tx('لا أحداث في هذا اليوم. الأحداث القادمة بالأسفل.')}</p>}
    <States loading={loading} error={error}
      empty={!loading && todays.length === 0 && upcoming.length === 0}
      emptyTitle='لا أحداث في هذا اليوم'
      emptyBody='ستظهر حصص هذا اليوم وامتحاناته هنا فور جدولتها. اختر يومًا آخر من الشريط بالأعلى.'
      reload={() => void load()}
      moments={{ loading: CalendarLoading, error: CalendarError, empty: CalendarEmpty }}>
      <Timeline entries={todays.map((e, i) => ({
        id: e.id, title: e.title, strong: i === 0,
        sub: [kindLabel(e.kind, lang), e.sub].filter(Boolean).join(' · '),
        when: e.time,
      }))}/>
    </States>
    {upcoming.length > 0 && <CalendarProgress><section className="mt-8" aria-label={tx('الأحداث القادمة')}>
      <h2 className="text-2xl font-extrabold mb-4">{tx('الأحداث القادمة')}</h2>
      <Timeline entries={upcoming.map(e => ({
        id: e.id, title: e.title,
        sub: [kindLabel(e.kind, lang), e.sub].filter(Boolean).join(' · '),
        when: dateLong(new Date(`${e.date}T12:00:00`), lang) + (e.time ? ` · ${e.time}` : ''),
      }))}/>
    </section></CalendarProgress>}
  </div></CalendarEnter>
}
