import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { childrenRows, date, nameOr, num, text, formatPercent } from '../lib/format'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, StatusChip, DismissibleNotice, Percent } from '../components/ui'
import { ExamsEnter } from '../motion/domains/exams/ExamsEnter'
import { ExamsPress } from '../motion/domains/exams/ExamsPress'
import { ExamsHighlight } from '../motion/domains/exams/ExamsHighlight'
import { ExamsSuccess } from '../motion/domains/exams/ExamsSuccess'
import { ExamsError } from '../motion/domains/exams/ExamsError'
import { ExamsExit } from '../motion/domains/exams/ExamsExit'
import { ExamsLoading } from '../motion/domains/exams/ExamsLoading'
import { ExamsEmpty } from '../motion/domains/exams/ExamsEmpty'

const err = (e: unknown) => e instanceof Error ? e.message : 'حدث خطأ'
const pct = (v: unknown) => v === null || v === undefined || v === '' ? '' : formatPercent(Number(v))

/* ---------- Staff: one exam's results + manual/Forms grade entry ---------- */
export function ExamResults() {
  const { examId } = useParams()
  const { orgId, role } = useAuth()
  const { tx } = useLang()
  const exam = useApi<Row>(examId && orgId ? `/exams/${examId}${qs({ organization_id: orgId })}` : null)
  const [limit, setLimit] = useState(50)
  const results = useApi<Page<Row>>(examId && orgId
    ? `/exams/${examId}/results${qs({ organization_id: orgId, per_page: limit })}` : null)
  const groupId = exam.data?.group_id ? String(exam.data.group_id) : null
  const roster = useApi<Page<Row>>(orgId && exam.data
    ? `/students${qs({ organization_id: orgId, group_id: groupId ?? undefined, per_page: limit })}` : null)
  const [marks, setMarks] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const total = Number(exam.data?.total_marks ?? 0)
  const resultByStudent = useMemo(() => {
    const m = new Map<string, Row>()
    for (const r of results.data?.items ?? []) m.set(String(r.student_id), r)
    return m
  }, [results.data])
  const students = useMemo(() => {
    const seen = new Map<string, Row>()
    for (const s of roster.data?.items ?? []) seen.set(String(s.id), s)
    for (const r of results.data?.items ?? [])
      if (!seen.has(String(r.student_id)))
        seen.set(String(r.student_id), { id: r.student_id, full_name: r.student_name })
    return [...seen.values()]
  }, [roster.data, results.data])
  useEffect(() => {
    const next: Record<string, string> = {}
    for (const [sid, r] of resultByStudent) next[sid] = String(r.marks ?? '')
    setMarks(prev => ({ ...next, ...Object.fromEntries(
      Object.entries(prev).filter(([sid]) => !(sid in next))) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.data])
  const graded = students.filter(s => resultByStudent.has(String(s.id))).length
  const average = graded
    ? Math.round(students.reduce((sum, s) =>
        sum + Number(resultByStudent.get(String(s.id))?.percentage ?? 0), 0) / graded)
    : null
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const entries = students
      .map(s => ({ student_id: String(s.id), raw: (marks[String(s.id)] ?? '').trim() }))
      .filter(x => x.raw !== '')
    if (!entries.length) {
      setMsg({ text: tx('أدخل درجة واحدة على الأقل قبل الحفظ.'), ok: false }); return
    }
    for (const x of entries) {
      const v = Number(x.raw)
      if (!Number.isFinite(v) || v < 0 || v > total) {
        setMsg({ text: `${tx('الدرجة يجب أن تكون بين صفر و')} ${num(total)}.`, ok: false }); return
      }
    }
    setBusy(true); setMsg(null)
    try {
      await api(`/exams/${examId}/results${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { results: entries.map(x => ({ student_id: x.student_id, marks: Number(x.raw) })) },
      })
      setMsg({ text: tx('تم حفظ النتائج.'), ok: true })
      await results.reload()
    } catch (ex) { setMsg({ text: `${err(ex)} ${tx('لم تُحفظ أي درجة في هذه المحاولة.')}`, ok: false }) }
    finally { setBusy(false) }
  }
  // Backend RBAC: assistants may NOT enter grades (record_results
  // owner/admin/group teacher only) — hide entry UI instead of
  // letting it 403 after typing (Wave 2b prior note).
  const canEnter = role === 'ORGANIZATION_OWNER' || role === 'ADMIN' || role === 'TEACHER'
  const rosterTotal = roster.data?.total ?? students.length
  const hasMore = students.length < rosterTotal
  return <ExamsEnter><div>
    <PageHead title={tx('نتائج الامتحان')} sub={nameOr(exam.data?.title, tx('الامتحان الحالي'))} />
    <ExamsHighlight><HeroCard label={`${tx('تم تصحيحه')} ${num(graded)} ${tx('من')} ${num(students.length)}`}
      value={num(graded)}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip value={exam.data?.status} />
        <span>{tx('الدرجة الكلية')} {num(total)}</span>
        {average !== null && <span>· {tx('المتوسط')} <Percent value={average}/></span>}
        {exam.data?.exam_date ? <span>· {date(exam.data.exam_date)}</span> : null}
      </div>
    </HeroCard></ExamsHighlight>
    {exam.data?.status === 'draft' &&
      <p role="note" className="soft-card p-4 mb-4 font-bold">
        {tx('هذا الامتحان مسودة. انشره أولًا حتى تظهر نتائجه للطلاب وأولياء الأمور.')}
      </p>}
    <States loading={exam.loading || results.loading} error={exam.errorObj ?? results.errorObj ?? exam.error}
      empty={!exam.loading && students.length === 0} reload={() => void results.reload()}
      moments={{ loading: ExamsLoading, error: ExamsError, empty: ExamsEmpty }}>
      <form onSubmit={save}>
        <div className="grid gap-2 mb-4">
          {students.map(s => {
            const sid = String(s.id)
            const r = resultByStudent.get(sid)
            return <div key={sid} className="row-card p-3 flex items-center gap-3 min-h-[72px]">
              <span className="flex-1 min-w-0">
                <span dir="auto" className="font-extrabold block truncate">
                  {nameOr(s.full_name, tx('طالب بدون اسم'))}</span>
                <span className="text-muted font-semibold text-sm">
                  {r ? <>{tx('تم التصحيح')} · <bdi dir="ltr">{pct(r.percentage)}</bdi></> : tx('لم تُسجَّل درجة بعد')}
                </span>
              </span>
              {canEnter
                ? <label className="flex-none">
                    <span className="sr-only">{tx('درجة')} {nameOr(s.full_name, '')}</span>
                    <input className="input !w-24 text-center" dir="ltr" type="number"
                      inputMode="decimal" min="0" max={total || undefined} step="0.25"
                      value={marks[sid] ?? ''}
                      onChange={e => setMarks({ ...marks, [sid]: e.target.value })} />
                  </label>
                : <span className="font-extrabold">{r ? `${num(r.marks)} / ${num(total)}` : ''}</span>}
            </div>
          })}
        </div>
        {hasMore && <button type="button" className="btn btn-soft w-full min-h-12 mb-4"
          onClick={() => setLimit(l => l + 50)}>
          {tx('عرض المزيد من الطلاب')} ({num(students.length)} / {num(rosterTotal)})</button>}
        {msg && <DismissibleNotice onClose={() => setMsg(null)}
          Moment={msg.ok ? ExamsSuccess : ExamsError} ExitMoment={ExamsExit}>
          {tx(msg.text)}</DismissibleNotice>}
        {canEnter && <div className="sticky-above-dock mt-2">
          <ExamsPress><button className="btn btn-primary w-full min-h-12" disabled={busy}>
            {busy ? tx('جارٍ الحفظ…') : tx('حفظ النتائج')}</button></ExamsPress>
        </div>}
      </form>
    </States>
  </div></ExamsEnter>
}

/* ---------- Student / parent: my results (own or linked children) ---------- */
export function MyResults() {
  const { orgId, isStudent, isParent } = useAuth()
  const { tx } = useLang()
  const me = useApi<Row>(orgId && isStudent ? `/me/student${qs({ organization_id: orgId })}`
    : orgId && isParent ? `/me/children${qs({ organization_id: orgId })}` : null)
  const children: Row[] = isParent ? childrenRows<Row>(me.data) : []
  const [childId, setChildId] = useState<string | null>(null)
  const child = children.find(c => String(c.id) === childId) ?? children[0]
  const studentId = isStudent
    ? (me.data?.id ? String(me.data.id) : null)
    : (child?.id ? String(child.id) : null)
  const results = useApi<Page<Row>>(orgId && studentId
    ? `/students/${studentId}/results${qs({ organization_id: orgId, per_page: 50 })}` : null)
  const rows = results.data?.items ?? []
  const average = rows.length
    ? Math.round(rows.reduce((sum, r) => sum + Number(r.percentage ?? 0), 0) / rows.length)
    : null
  return <ExamsEnter><div>
    <PageHead title={tx(isParent ? 'نتائج الأبناء' : 'نتائجي')}
      sub={tx('الدرجة تظهر هنا بعد التسليم والتصحيح.')} />
    <ExamsHighlight><HeroCard label={tx('متوسط النتائج')}
      value={average === null ? tx('لا نتائج بعد') : num(average)}>
      <div>{average !== null && <Percent value={average}/>} · {num(rows.length)} {tx('امتحانًا مصححًا')}</div>
    </HeroCard></ExamsHighlight>
    {isParent && children.length > 1 &&
      <Field label={tx('اختيار الابن')}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={tx('الأبناء')}>
          {children.map(c => {
            const on = child != null && String(c.id) === String(child.id)
            return <button key={String(c.id)} type="button" aria-pressed={on}
              onClick={() => setChildId(String(c.id))}
              className={`chip !min-h-12 ${on ? 'chip-on' : 'bg-white'}`}>
              {nameOr(c.full_name, tx('ابن بدون اسم'))}</button>
          })}
        </div>
      </Field>}
    <States loading={me.loading || results.loading} error={me.errorObj ?? results.errorObj ?? me.error}
      empty={!me.loading && !results.loading && rows.length === 0}
      reload={() => void results.reload()}
      moments={{ loading: ExamsLoading, error: ExamsError, empty: ExamsEmpty }}>
      <div className="grid gap-2">
        {rows.map(r => <div key={String(r.id)} className="row-card p-4 flex items-center gap-3 min-h-[72px]">
          <span className="flex-1 min-w-0">
            <span dir="auto" className="font-extrabold block truncate">
              {nameOr(r.exam_title, tx('امتحان'))}</span>
            <span className="text-muted font-semibold text-sm">
              {r.exam_date ? date(r.exam_date) : text(r.student_name)}
            </span>
          </span>
          <span className="text-end flex-none">
            <span className="font-extrabold block"><bdi dir="ltr">{num(r.marks)} / {num(r.total_marks)}</bdi></span>
            <span className="chip chip-on"><bdi dir="ltr">{pct(r.percentage)}</bdi></span>
          </span>
        </div>)}
      </div>
      {isStudent && <ExamsPress className="mt-4 block">
        <Link className="btn btn-soft w-full min-h-12" to="/">{tx('العودة إلى امتحاناتي')}</Link>
      </ExamsPress>}
    </States>
  </div></ExamsEnter>
}
