import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { text } from '../lib/format'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, Avatar, Bidi, DayStrip, StatusChip, DismissibleNotice } from '../components/ui'
import { attendanceRoster, type RosterRow } from '../lib/endpoints'
import { motion } from 'motion/react'
import { Stagger, staggerItem, Stamp } from '../components/motion'
// All 10 Attendance moments in real states: Enter root, Highlight
// hero, Progress marked bar, Idle full-roster stamp, Press QR/save,
// Loading busy-save + States, Empty/Error via States, Success/Error
// message, Exit on message dismiss.
import { AttendanceEnter } from '../motion/domains/attendance/AttendanceEnter'
import { AttendancePress } from '../motion/domains/attendance/AttendancePress'
import { AttendanceHighlight } from '../motion/domains/attendance/AttendanceHighlight'
import { AttendanceSuccess } from '../motion/domains/attendance/AttendanceSuccess'
import { AttendanceError } from '../motion/domains/attendance/AttendanceError'
import { AttendanceLoading } from '../motion/domains/attendance/AttendanceLoading'
import { AttendanceEmpty } from '../motion/domains/attendance/AttendanceEmpty'
import { AttendanceExit } from '../motion/domains/attendance/AttendanceExit'
import { AttendanceIdle } from '../motion/domains/attendance/AttendanceIdle'
import { AttendanceProgress } from '../motion/domains/attendance/AttendanceProgress'
import { ListsPress } from '../motion/domains/lists/ListsPress'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const weekOf = (center: Date) => Array.from({ length: 7 }, (_, i) => {
  const d = new Date(center); d.setDate(d.getDate() - 3 + i); return d
})
const MARKS: [string, string][] = [['present', 'حاضر'], ['late', 'متأخر'], ['absent', 'غائب']]

/** Roster-first attendance: day strip, group, tap to mark, save once.
    Reads /attendance/roster when present, falls back to students+records. */
export function Attendance() {
  const { orgId } = useAuth()
  const groups = useApi<Page<Row>>(orgId ? `/groups${qs({ organization_id: orgId, per_page: 50 })}` : null)
  const [groupId, setGroupId] = useState('')
  const [day, setDay] = useState(iso(new Date()))
  const [rows, setRows] = useState<RosterRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const first = groups.data?.items?.[0]
    if (!groupId && first) setGroupId(String(first.id))
  }, [groups.data, groupId])
  const load = useCallback(async () => {
    if (!orgId || !groupId) return
    setLoading(true); setError(null)
    try { setRows(await attendanceRoster(orgId, groupId, day)) }
    catch (e) { setError(e instanceof Error ? e.message : 'error') }
    finally { setLoading(false) }
  }, [orgId, groupId, day])
  useEffect(() => { void load() }, [load])
  const present = rows.filter(r => r.status === 'present').length
  const marked = rows.filter(r => r.status).length
  function mark(id: string, status: string) {
    setRows(rs => rs.map(r => r.student_id === id
      ? { ...r, status: r.status === status ? null : status } : r))
  }
  async function save() {
    if (!orgId || !groupId) return
    const records = rows.filter(r => r.status)
      .map(r => ({ student_id: r.student_id, status: r.status as string }))
    if (!records.length) { setMsg({ text: 'علّم طالب واحد على الأقل الأول', ok: false }); return }
    setBusy(true); setMsg(null)
    try {
      await api(`/attendance${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { group_id: groupId, session_date: day, records } })
      setMsg({ text: `اتسجل حضور ${records.length} طالب`, ok: true })
      await load()
    } catch (e) { setMsg({ text: e instanceof Error ? e.message : 'error', ok: false }) }
    finally { setBusy(false) }
  }
  return <AttendanceEnter><div>
    <PageHead title="حضور النهاردة أول بأول" sub="اختار اليوم والمجموعة وعلّم على كل طالب"
      action={<AttendancePress className="inline-block"><Link className="btn btn-soft" to="/attendance/scan">مسح QR</Link></AttendancePress>}/>
    <AttendanceHighlight><HeroCard label="حاضر لحد دلوقتي" value={`${present} / ${rows.length}`}>
      <div className="flex items-center justify-between gap-3">
        <span>اتعلّم {marked} من {rows.length} طالب</span>
        {rows.length > 0 && marked === rows.length &&
          <AttendanceIdle className="inline-block"><Stamp>كشف كامل</Stamp></AttendanceIdle>}
      </div>
      <AttendanceProgress><div aria-hidden className="mt-3 h-2 rounded-full bg-white/25 overflow-hidden">
        <div className="h-full w-full rounded-full bg-white origin-right ltr:origin-left transition-transform duration-300"
          style={{ transform: `scaleX(${rows.length ? marked / rows.length : 0})` }}/>
      </div></AttendanceProgress>
    </HeroCard></AttendanceHighlight>
    <DayStrip days={weekOf(new Date(`${day}T12:00:00`))} selected={day} onSelect={setDay}/>
    <Field label="المجموعة">
      <select className="input" value={groupId} onChange={e => setGroupId(e.target.value)}>
        <option value="">اختر مجموعة…</option>
        {(groups.data?.items ?? []).map(g =>
          <option key={String(g.id)} value={String(g.id)}>{text(g.name)}</option>)}
      </select></Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? AttendanceSuccess : AttendanceError} ExitMoment={AttendanceExit}>
      {msg.text}</DismissibleNotice>}
    <States loading={loading || groups.loading} error={error ?? groups.error}
      empty={!loading && !!groupId && rows.length === 0} reload={() => void load()}
      moments={{ loading: AttendanceLoading, error: AttendanceError, empty: AttendanceEmpty }}>
      <Stagger><div className="grid gap-3">
        {rows.map(r => <motion.div key={r.student_id} variants={staggerItem}
          className="row-card p-4">
          <div className="flex items-center gap-3 mb-3">
            <Avatar name={r.full_name} src={r.avatar_url ?? r.photo_url} size={48}/>
            <span className="flex-1 min-w-0">
              <span className="font-extrabold block truncate">{r.full_name}</span>
              {r.code && <span className="text-muted text-sm font-semibold">كود <Bidi>{r.code}</Bidi></span>}
            </span>
            {r.status ? <StatusChip value={r.status}/> : <span className="status status-faint">لسه</span>}
          </div>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={`حالة ${r.full_name}`}>
            {MARKS.map(([v, label]) =>
              <ListsPress key={v}><button aria-pressed={r.status === v} onClick={() => mark(r.student_id, v)}
                className={`chip justify-center !min-h-12 w-full ${r.status === v ? 'chip-on' : 'bg-white'}`}>{label}</button></ListsPress>)}
          </div>
        </motion.div>)}
      </div></Stagger>
      {rows.length > 0 && (busy
        ? <AttendanceLoading className="mt-5"><button className="btn btn-primary w-full" disabled>جاري الحفظ…</button></AttendanceLoading>
        : <AttendancePress className="mt-5"><button className="btn btn-primary w-full"
            onClick={() => void save()}>حفظ الحضور</button></AttendancePress>)}
    </States>
  </div></AttendanceEnter>
}
