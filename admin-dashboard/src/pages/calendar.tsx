import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { PageHead, HeroCard, States, DayStrip, Timeline } from '../components/ui'
import { calendarEvents, type CalEvent } from '../lib/endpoints'
import { enumLabel } from '../lib/format'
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
const kindLabel = (kind: string) => enumLabel(kind) || 'حدث'
/** Calendar: day strip (selected = royal capsule, dot = events)
    over a timeline of the selected day. Month arrows move the strip. */
export function Calendar() {
  const { orgId } = useAuth()
  const [day, setDay] = useState(iso(new Date()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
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
    } catch (e) { setError(e instanceof Error ? e.message : 'error') }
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
    <PageHead title="تقويمك من غير لخبطة" sub="حصص وامتحانات ومواعيد في خط واحد"/>
    <CalendarHighlight><HeroCard label={center.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}
      value={String(todays.length)}>
      <CalendarIdle className="inline-block"><span>حدث في اليوم المختار · {events.length} حدث حوالين الشهر ده</span></CalendarIdle>
    </HeroCard></CalendarHighlight>
    <div className="flex items-center gap-2">
      <CalendarPress className="inline-block"><button className="chip !min-h-12" aria-label="أسبوع قبل" onClick={() => shift(-7)}><ArrowDraw className="inline-block"><ChevronRight size={20} strokeWidth={2.4} aria-hidden/></ArrowDraw></button></CalendarPress>
      <div className="flex-1 min-w-0">
        <DayStrip days={days} selected={day} onSelect={setDay} marked={marked}/>
      </div>
      <CalendarPress className="inline-block"><button className="chip !min-h-12" aria-label="أسبوع بعد" onClick={() => shift(7)}><ArrowDraw className="inline-block"><ChevronLeft size={20} strokeWidth={2.4} aria-hidden/></ArrowDraw></button></CalendarPress>
    </div>
    <States loading={loading} error={error} empty={!loading && todays.length === 0}
      reload={() => void load()}
      moments={{ loading: CalendarLoading, error: CalendarError, empty: CalendarEmpty }}>
      <Timeline entries={todays.map((e, i) => ({
        id: e.id, title: e.title, strong: i === 0,
        sub: [kindLabel(e.kind), e.sub].filter(Boolean).join(' · '),
        when: e.time,
      }))}/>
    </States>
    {upcoming.length > 0 && <CalendarProgress><section className="mt-8" aria-label="اللي جاي">
      <h2 className="text-2xl font-extrabold mb-4">اللي جاي</h2>
      <Timeline entries={upcoming.map(e => ({
        id: e.id, title: e.title,
        sub: [kindLabel(e.kind), e.sub].filter(Boolean).join(' · '),
        when: new Date(`${e.date}T12:00:00`).toLocaleDateString('ar-EG',
          { weekday: 'long', day: 'numeric', month: 'long' }) + (e.time ? ` · ${e.time}` : ''),
      }))}/>
    </section></CalendarProgress>}
  </div></CalendarEnter>
}
