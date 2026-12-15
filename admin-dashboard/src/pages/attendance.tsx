import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { text } from '../lib/format'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, Avatar, Bidi, DayStrip, StatusChip } from '../components/ui'
import { attendanceRoster, type RosterRow } from '../lib/endpoints'
import { motion } from 'motion/react'
import { Stagger, staggerItem, Stamp } from '../components/motion'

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
  const [msg, setMsg] = useState<string | null>(null)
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
    if (!records.length) { setMsg('علّم طالب واحد على الأقل الأول'); return }
    setBusy(true); setMsg(null)
    try {
      await api(`/attendance${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { group_id: groupId, session_date: day, records } })
      setMsg(`اتسجل حضور ${records.length} طالب`)
      await load()
    } catch (e) { setMsg(e instanceof Error ? e.message : 'error') }
    finally { setBusy(false) }
  }
  return <div>
    <PageHead title="حضور النهاردة أول بأول" sub="اختار اليوم والمجموعة وعلّم على كل طالب"
      action={<Link className="btn btn-soft" to="/attendance/scan">مسح QR</Link>}/>
    <HeroCard label="حاضر لحد دلوقتي" value={`${present} / ${rows.length}`}>
      <div className="flex items-center justify-between gap-3">
        <span>اتعلّم {marked} من {rows.length} طالب</span>
        {rows.length > 0 && marked === rows.length && <Stamp>كشف كامل</Stamp>}
      </div>
    </HeroCard>
    <DayStrip days={weekOf(new Date(`${day}T12:00:00`))} selected={day} onSelect={setDay}/>
    <Field label="المجموعة">
      <select className="input" value={groupId} onChange={e => setGroupId(e.target.value)}>
        <option value="">اختر مجموعة…</option>
        {(groups.data?.items ?? []).map(g =>
          <option key={String(g.id)} value={String(g.id)}>{text(g.name)}</option>)}
      </select></Field>
    {msg && <div role="status" className="mb-4 soft-card p-4 font-bold">{msg}</div>}
    <States loading={loading || groups.loading} error={error ?? groups.error}
      empty={!loading && !!groupId && rows.length === 0} reload={() => void load()}>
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
              <button key={v} aria-pressed={r.status === v} onClick={() => mark(r.student_id, v)}
                className={`chip justify-center !min-h-12 ${r.status === v ? 'chip-on' : 'bg-white'}`}>{label}</button>)}
          </div>
        </motion.div>)}
      </div></Stagger>
      {rows.length > 0 && <button className="btn btn-primary w-full mt-5" disabled={busy}
        onClick={() => void save()}>{busy ? 'جاري الحفظ…' : 'حفظ الحضور'}</button>}
    </States>
  </div>
}
