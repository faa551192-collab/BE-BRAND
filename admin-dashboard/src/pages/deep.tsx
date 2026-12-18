import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { countLabel, branchesAr, date, daysAr, GRADE_OPTIONS, nameOr, pointsAr, questionsAr, studentsAr, text } from '../lib/format'
import { validateEditorQuestions, type EditorQuestion, type ExamStatus } from '../lib/examValidation'
import { Check, Minus, Plus, X } from 'lucide-react'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, EmptyState, Field, Bidi, StatusChip, DismissibleNotice, FileInput, PasswordInput } from '../components/ui'
import { OverflowMenu } from '../components/menu'
// Motion wiring per screen domain: qr / exams / groups(print,branches)
// / upload / whatsapp / leaderboard / reports+settings(exports).
// Msg notices: Success/Error in, Exit on dismiss, everywhere.
import { QrEnter } from '../motion/domains/qr/QrEnter'
import { QrPress } from '../motion/domains/qr/QrPress'
import { QrHighlight } from '../motion/domains/qr/QrHighlight'
import { QrSuccess } from '../motion/domains/qr/QrSuccess'
import { QrError } from '../motion/domains/qr/QrError'
import { QrLoading } from '../motion/domains/qr/QrLoading'
import { QrExit } from '../motion/domains/qr/QrExit'
import { ExamsEnter } from '../motion/domains/exams/ExamsEnter'
import { ExamsPress } from '../motion/domains/exams/ExamsPress'
import { ExamsHighlight } from '../motion/domains/exams/ExamsHighlight'
import { ExamsSuccess } from '../motion/domains/exams/ExamsSuccess'
import { ExamsError } from '../motion/domains/exams/ExamsError'
import { ExamsExit } from '../motion/domains/exams/ExamsExit'
import { ExamsProgress } from '../motion/domains/exams/ExamsProgress'
import { GroupsEnter } from '../motion/domains/groups/GroupsEnter'
import { GroupsPress } from '../motion/domains/groups/GroupsPress'
import { GroupsHighlight } from '../motion/domains/groups/GroupsHighlight'
import { GroupsLoading } from '../motion/domains/groups/GroupsLoading'
import { GroupsEmpty } from '../motion/domains/groups/GroupsEmpty'
import { GroupsError } from '../motion/domains/groups/GroupsError'
import { UploadEnter } from '../motion/domains/upload/UploadEnter'
import { UploadPress } from '../motion/domains/upload/UploadPress'
import { UploadHighlight } from '../motion/domains/upload/UploadHighlight'
import { UploadSuccess } from '../motion/domains/upload/UploadSuccess'
import { UploadError } from '../motion/domains/upload/UploadError'
import { UploadLoading } from '../motion/domains/upload/UploadLoading'
import { UploadExit } from '../motion/domains/upload/UploadExit'
import { UploadProgress } from '../motion/domains/upload/UploadProgress'
import { WhatsAppEnter } from '../motion/domains/whatsapp/WhatsAppEnter'
import { WhatsAppPress } from '../motion/domains/whatsapp/WhatsAppPress'
import { WhatsAppHighlight } from '../motion/domains/whatsapp/WhatsAppHighlight'
import { WhatsAppSuccess } from '../motion/domains/whatsapp/WhatsAppSuccess'
import { WhatsAppError } from '../motion/domains/whatsapp/WhatsAppError'
import { WhatsAppLoading } from '../motion/domains/whatsapp/WhatsAppLoading'
import { WhatsAppEmpty } from '../motion/domains/whatsapp/WhatsAppEmpty'
import { WhatsAppExit } from '../motion/domains/whatsapp/WhatsAppExit'
import { WhatsAppIdle } from '../motion/domains/whatsapp/WhatsAppIdle'
import { WhatsAppProgress } from '../motion/domains/whatsapp/WhatsAppProgress'
import { LeaderboardEnter } from '../motion/domains/leaderboard/LeaderboardEnter'
import { LeaderboardHighlight } from '../motion/domains/leaderboard/LeaderboardHighlight'
import { LeaderboardLoading } from '../motion/domains/leaderboard/LeaderboardLoading'
import { LeaderboardEmpty } from '../motion/domains/leaderboard/LeaderboardEmpty'
import { LeaderboardError } from '../motion/domains/leaderboard/LeaderboardError'
import { LeaderboardProgress } from '../motion/domains/leaderboard/LeaderboardProgress'
import { AdminEnter } from '../motion/domains/admin/AdminEnter'
import { AdminPress } from '../motion/domains/admin/AdminPress'
import { AdminHighlight } from '../motion/domains/admin/AdminHighlight'
import { AdminSuccess } from '../motion/domains/admin/AdminSuccess'
import { AdminError } from '../motion/domains/admin/AdminError'
import { AdminLoading } from '../motion/domains/admin/AdminLoading'
import { AdminEmpty } from '../motion/domains/admin/AdminEmpty'
import { AdminExit } from '../motion/domains/admin/AdminExit'
import { ReportsEnter } from '../motion/domains/reports/ReportsEnter'
import { ReportsPress } from '../motion/domains/reports/ReportsPress'
import { ReportsHighlight } from '../motion/domains/reports/ReportsHighlight'
import { ReportsSuccess } from '../motion/domains/reports/ReportsSuccess'
import { ReportsError } from '../motion/domains/reports/ReportsError'
import { ReportsExit } from '../motion/domains/reports/ReportsExit'
import { ReportsIdle } from '../motion/domains/reports/ReportsIdle'
import { ReportsProgress } from '../motion/domains/reports/ReportsProgress'
import { SettingsEnter } from '../motion/domains/settings/SettingsEnter'
import { SettingsPress } from '../motion/domains/settings/SettingsPress'
import { SettingsHighlight } from '../motion/domains/settings/SettingsHighlight'
import { FormsHighlight } from '../motion/domains/forms/FormsHighlight'
import { FormsPress } from '../motion/domains/forms/FormsPress'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { StampIn } from '../motion/highlighters/StampIn'
import { Float } from '../motion/primitives/Float'
import { ChampionEntrance } from '../components/champion'
import { PushSubscribe } from './parity'

const err = (e: unknown) => e instanceof Error ? e.message : 'حدث خطأ'
function useGroups() {
  const { orgId } = useAuth()
  const g = useApi<Page<Row>>(orgId ? `/groups${qs({ organization_id: orgId, per_page: 50 })}` : null)
  return { orgId, groups: g.data?.items ?? [], loading: g.loading, error: g.error, reload: g.reload }
}
function GroupSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { tx } = useLang()
  const { groups } = useGroups()
  return <Field label={tx('المجموعة')}><select className="input" value={value} onChange={e => onChange(e.target.value)} required>
    <option value="">{tx('اختر مجموعة…')}</option>
    {groups.map(g => <option key={String(g.id)} value={String(g.id)}>{text(g.name)}</option>)}
  </select></Field>
}

/* ---------- QR attendance scan (camera + manual fallback) ---------- */
export function QrScan() {
  const { orgId } = useAuth(); const { tx } = useLang()
  const [groupId, setGroupId] = useState('')
  const [payload, setPayload] = useState('')
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [scanning, setScanning] = useState(false)
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null)
  useEffect(() => () => { void scannerRef.current?.stop().catch(() => {}) }, [])
  async function submit(code: string) {
    if (!groupId) { setMsg({ text: 'اختر المجموعة أولًا', ok: false }); return }
    try {
      const r = await api<Row>(`/attendance/scan${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { group_id: groupId, qr_payload: code.trim() } })
      setMsg({ text: r.already_recorded ? `${tx('مسجل من قبل:')} ${text(r.full_name)}` : `${tx('تم تسجيل حضور')} ${text(r.full_name)}`, ok: true })
      setPayload('')
    } catch (e) { setMsg({ text: err(e), ok: false }) }
  }
  async function startCamera() {
    setMsg(null)
    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      const scanner = new Html5Qrcode('qr-reader')
      scannerRef.current = scanner as never
      setScanning(true)
      await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 },
        decoded => { void scanner.stop().catch(() => {}); setScanning(false); void submit(decoded) },
        () => {})
    } catch { setScanning(false); setMsg({ text: 'الكاميرا غير متاحة. أدخل رمز الطالب يدويًا أدناه', ok: false }) }
  }
  return <QrEnter><div><PageHead title={tx('تسجيل الحضور')} sub={tx('امسح رمز QR الخاص بالطالب أو أدخل الرمز يدويًا')} />
    <QrHighlight><HeroCard label={tx('التسجيل بالمسح')} value="QR"><div>{tx('كل عملية مسح تسجل طالبًا واحدًا، والتكرار لا يضاعف السجل')}</div></HeroCard></QrHighlight>
    <GroupSelect value={groupId} onChange={setGroupId} />
    <div id="qr-reader" className="rounded-3xl overflow-hidden soft-card min-h-40 mb-4" />
    {scanning
      ? <QrLoading className="mb-4"><p className="font-bold text-center">{tx('جارٍ المسح… وجّه الكاميرا إلى رمز الطالب')}</p></QrLoading>
      : <QrPress className="mb-4"><button className="btn btn-primary w-full" onClick={() => void startCamera()}>{tx('تشغيل الكاميرا')}</button></QrPress>}
    <form onSubmit={e => { e.preventDefault(); void submit(payload) }}>
      <FormsHighlight><Field label={tx('رمز QR يدويًا')}><input className="input" dir="ltr" value={payload} onChange={e => setPayload(e.target.value)} required /></Field></FormsHighlight>
      <QrPress><button className="btn btn-soft w-full">{tx('تسجيل الحضور')}</button></QrPress></form>
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3"
      onClose={() => setMsg(null)} Moment={msg.ok ? QrSuccess : QrError} ExitMoment={QrExit}>{tx(msg.text)}</DismissibleNotice>}</div></QrEnter>
}

/* ---------- MCQ editor (create + lifecycle + replace questions) ---------- */
type Q = EditorQuestion
const blankQ = (): Q => ({ question_text: '', options: ['', '', '', ''], correct_option: 0 })
export function McqEditor() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const [title, setTitle] = useState(''); const [marks, setMarks] = useState('30')
  const [groupId, setGroupId] = useState(''); const [qsList, setQsList] = useState<Q[]>([blankQ()])
  const [mode, setMode] = useState('mcq'); const [formsUrl, setFormsUrl] = useState(''); const [timeLimit, setTimeLimit] = useState('')
  const [examDate, setExamDate] = useState('')
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const exams = useApi<Page<Row>>(orgId ? `/exams${qs({ organization_id: orgId, per_page: 50 })}` : null)
  // Read ?edit=<id> from the URL directly: the editor also renders
  // outside a Router in unit tests.
  const searchParams = new URLSearchParams(window.location.search)
  const [editId, setEditId] = useState('')
  const [loadedQuestions, setLoadedQuestions] = useState('')
  const editExam = (exams.data?.items ?? []).find(x => String(x.id) === editId)
  const editStatus = editExam ? String(editExam.status ?? 'published') : null
  async function loadQuestions(id: string) {
    setEditId(id); if (!id) return
    const found = (exams.data?.items ?? []).find(x => String(x.id) === id)
    if (found) {
      // Batch C: prefill every create field for editing.
      setTitle(text(found.title)); setMarks(String(found.total_marks ?? '30'))
      setGroupId(found.group_id ? String(found.group_id) : '')
      setMode(String(found.mode ?? 'mcq'))
      setFormsUrl(text(found.forms_url))
      setTimeLimit(found.time_limit_minutes ? String(found.time_limit_minutes) : '')
    }
    if (found?.exam_date) setExamDate(String(found.exam_date).slice(0, 10))
    try {
      const r = await api<{ questions: Q[] }>(`/exams/${id}/questions${qs({ organization_id: orgId })}`)
      setQsList(r.questions.length ? r.questions : [blankQ()])
      setLoadedQuestions(JSON.stringify(r.questions.map(q => ({
        question_text: q.question_text,
        options: q.options.map(o => o.trim()),
        correct_option: q.correct_option }))))
      setMsg({ text: 'تم تحميل الأسئلة. عدّلها ثم احفظها', ok: true })
    } catch (e) { setMsg({ text: err(e), ok: false }) }
  }
  const editParam = searchParams.get('edit') ?? ''
  useEffect(() => {
    if (editParam && !editId && exams.data?.items?.length
        && exams.data.items.some(x => String(x.id) === editParam))
      void loadQuestions(editParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editParam, exams.data])
  const validationError = mode === 'mcq' || editId
    ? validateEditorQuestions(qsList, lang) : null
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  async function act(status: ExamStatus) {
    // B3: refuse inline, before any request — never filter options.
    if (validationError) { setMsg({ text: validationError, ok: false }); return }
    if (!editId && !groupId) { setMsg({ text: tx('اختر مجموعة الامتحان أولًا.'), ok: false }); return }
    if (status === 'scheduled' && (!examDate || examDate <= new Date().toISOString().slice(0, 10))) {
      setMsg({ text: tx('اختر تاريخًا مستقبليًا لجدولة الامتحان.'), ok: false }); return
    }
    if (!title.trim()) { setMsg({ text: tx('حقل مطلوب: عنوان الامتحان'), ok: false }); return }
    const questions = qsList.map(q => ({ ...q, options: q.options.map(o => o.trim()) }))
    setBusy(true); setMsg(null)
    try {
      if (editId) {
        await api(`/exams/${editId}${qs({ organization_id: orgId })}`,
          { method: 'PATCH', body: { title: title.trim(),
            total_marks: Number(marks), group_id: groupId || null, mode,
            forms_url: mode === 'forms' ? formsUrl.trim() : null,
            time_limit_minutes: timeLimit ? Number(timeLimit) : null } })
        if (mode === 'mcq')
          await api(`/exams/${editId}/questions${qs({ organization_id: orgId })}`,
            { method: 'PUT', body: { questions } })
        await api(`/exams/${editId}/status${qs({ organization_id: orgId })}`,
          { method: 'PATCH', body: { status, exam_date: examDate || null } })
      } else {
        await api(`/exams${qs({ organization_id: orgId })}`, { method: 'POST',
          body: { title, total_marks: Number(marks), group_id: groupId || null, mode,
            forms_url: mode === 'forms' ? formsUrl.trim() : null,
            time_limit_minutes: timeLimit ? Number(timeLimit) : null,
            status, exam_date: examDate || null,
            questions: mode === 'mcq' ? questions : null } })
      }
      setMsg({ text: tx(status === 'draft' ? 'تم حفظ الامتحان كمسودة. لن يراه الطلاب بعد.'
        : status === 'scheduled' ? 'تمت جدولة الامتحان. سيظهر للطلاب في تاريخه.'
        : 'تم نشر الامتحان. أصبح ظاهرًا للطلاب.'), ok: true })
      await exams.reload()
    } catch (ex) { setMsg({ text: err(ex), ok: false }) }
    finally { setBusy(false) }
  }
  async function saveEdits() {
    if (validationError) { setMsg({ text: validationError, ok: false }); return }
    if (!title.trim()) { setMsg({ text: tx('حقل مطلوب: عنوان الامتحان'), ok: false }); return }
    setBusy(true); setMsg(null)
    try {
      await api(`/exams/${editId}${qs({ organization_id: orgId })}`,
        { method: 'PATCH', body: { title: title.trim(),
          total_marks: Number(marks), group_id: groupId || null, mode,
          forms_url: mode === 'forms' ? formsUrl.trim() : null,
          time_limit_minutes: timeLimit ? Number(timeLimit) : null,
          exam_date: examDate || null } })
      // Questions travel only when actually changed: re-sending
      // untouched questions would hit the post-submission lock and
      // mask a successful title/field edit with an error.
      const questions = qsList.map(q => ({
        question_text: q.question_text,
        options: q.options.map(o => o.trim()),
        correct_option: q.correct_option }))
      if (mode === 'mcq' && JSON.stringify(questions) !== loadedQuestions)
        await api(`/exams/${editId}/questions${qs({ organization_id: orgId })}`,
          { method: 'PUT', body: { questions } })
      setMsg({ text: tx('تم حفظ التعديلات'), ok: true })
      await exams.reload()
    } catch (ex) { setMsg({ text: err(ex), ok: false }) }
    finally { setBusy(false) }
  }
  // F5b/F7b (Wave 2b): publish/schedule disabled until a title
  // exists, with the reason named inline before any API call.
  const titleMissing = !title.trim()
  const actionBtn = (status: ExamStatus, label: string, primary = false) =>
    <ExamsPress className="flex-1 min-w-[104px]">
      <button type="button" disabled={busy || qsList.length === 0 || (status !== 'draft' && titleMissing)}
        aria-describedby={status !== 'draft' && titleMissing ? 'exam-title-hint' : undefined}
        className={`btn w-full min-h-12 ${primary ? 'btn-primary' : 'btn-soft'}`}
        onClick={() => void act(status)}>{tx(label)}</button>
    </ExamsPress>
  return <ExamsEnter><div><PageHead title={tx('محرر الامتحان')} sub={tx('أسئلة اختيار من متعدد وتصحيح تلقائي')} />
    <ExamsHighlight><HeroCard label={tx('عدد الأسئلة')} value={countLabel(qsList.length, questionsAr, ['No questions', '1 question', 'questions'], lang)}><div>{tx('حدّد الإجابة الصحيحة لكل سؤال')}</div></HeroCard></ExamsHighlight>
    <Field label={tx('تعديل امتحان موجود (اختياري)')}><select className="input" value={editId} onChange={e => void loadQuestions(e.target.value)}>
      <option value="">{tx('امتحان جديد…')}</option>
      {(exams.data?.items ?? []).map(x => <option key={String(x.id)} value={String(x.id)}>{text(x.title)}</option>)}
    </select></Field>
    {editExam && <div className="soft-card p-4 mb-4 flex flex-wrap items-center gap-2 font-bold">
      <span dir="auto">{text(editExam.title)}</span>
      <StatusChip value={editStatus} />
      {editExam.exam_date ? <span>{tx('تاريخ الامتحان')}: {date(editExam.exam_date)}</span> : null}
      {editStatus !== 'draft' &&
        <span className="w-full text-muted">{tx('تُقفل الأسئلة بعد أول تسليم أو نتيجة حتى لا تتغير نتائج الطلاب.')}</span>}
    </div>}
    <form onSubmit={e => { e.preventDefault(); void act('draft') }}>
      {<><Field label={tx('عنوان الامتحان')}><input className="input" required dir="auto"
        placeholder={tx('مثال: امتحان الوحدة الأولى')} value={title} onChange={e => setTitle(e.target.value)} /></Field>
      {titleMissing && <p id="exam-title-hint" role="note" className="font-bold text-muted -mt-2 mb-4">
        {tx('أدخل عنوان الامتحان أولًا لتفعيل النشر والجدولة.')}</p>}
      <Field label={tx('الدرجة الكلية')}><input className="input" dir="ltr" type="number" min="1" required value={marks} onChange={e => setMarks(e.target.value)} /></Field>
      <GroupSelect value={groupId} onChange={setGroupId} />
      <Field label={tx('نوع الامتحان')}><select className="input" value={mode} onChange={e => setMode(e.target.value)}>
        <option value="mcq">{tx('اختيار من متعدد داخل التطبيق')}</option>
        <option value="forms">Google Forms</option>
        <option value="manual">{tx('درجات يدوية')}</option></select></Field>
      {mode === 'forms' && <Field label={tx('رابط Google Forms')}><input className="input" dir="ltr" required type="url"
        placeholder="https://docs.google.com/forms/…" value={formsUrl} onChange={e => setFormsUrl(e.target.value)} /></Field>}
      <Field label={tx('مدة الامتحان بالدقائق (اختياري)')}><input className="input" dir="ltr" type="number" min="1" max="600"
        value={timeLimit} onChange={e => setTimeLimit(e.target.value)} /></Field></>}
      <Field label={tx('تاريخ الامتحان (للجدولة)')}><input className="input" dir="ltr" type="date" min={tomorrow}
        value={examDate} onChange={e => setExamDate(e.target.value)} /></Field>
      {(mode === 'mcq' || editId) && <ExamsProgress><div>{qsList.map((q, i) => <fieldset key={i} className="soft-card p-4 mb-4">
        <legend className="font-extrabold px-2">{tx('سؤال')} {i + 1}</legend>
        <Field label={tx('نص السؤال')}><input className="input" dir="auto" required value={q.question_text}
          onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, question_text: e.target.value } : x))} /></Field>
        {q.options.map((o, k) => <div key={k} className="flex items-center gap-2 mb-2">
          <label className="min-h-12 min-w-12 grid place-items-center cursor-pointer flex-none">
            <input type="radio" name={`correct-${i}`} aria-label={`${tx('الإجابة الصحيحة')} ${k + 1}`} checked={q.correct_option === k}
              onChange={() => setQsList(qsList.map((x, j) => j === i ? { ...x, correct_option: k } : x))} /></label>
          <input className="input" dir="auto" placeholder={`${tx('اختيار')} ${k + 1}`} value={o}
            aria-invalid={!o.trim() && !!q.question_text.trim()}
            onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, options: x.options.map((y, m) => m === k ? e.target.value : y) } : x))} />
          {q.options.length > 2 &&
            <button type="button" className="btn btn-ghost !px-3 min-h-12 flex-none"
              aria-label={`${tx('حذف الخيار')} ${k + 1}`}
              onClick={() => setQsList(qsList.map((x, j) => j === i
                ? { ...x, options: x.options.filter((_, m) => m !== k),
                    correct_option: x.correct_option > k ? x.correct_option - 1
                      : Math.min(x.correct_option, x.options.length - 2) } : x))}>
              <X size={16} strokeWidth={1.5} aria-hidden /></button>}
        </div>)}
        <div className="flex flex-wrap gap-2">
          <ExamsPress className="inline-block"><button type="button" className="btn btn-soft min-h-12" onClick={() => setQsList([...qsList.slice(0, i + 1), blankQ(), ...qsList.slice(i + 1)])}><Plus size={16} strokeWidth={1.5} aria-hidden/>{tx('أضف سؤالًا')}</button></ExamsPress>
          {q.options.length < 6 &&
            <ExamsPress className="inline-block"><button type="button" className="btn btn-soft min-h-12"
              onClick={() => setQsList(qsList.map((x, j) => j === i ? { ...x, options: [...x.options, ''] } : x))}>
              <Plus size={16} strokeWidth={1.5} aria-hidden/>{tx('أضف خيارًا')}</button></ExamsPress>}
          <ExamsPress className="inline-block"><button type="button" className="btn btn-soft min-h-12" onClick={() => setQsList(qsList.filter((_, j) => j !== i))}>{tx('حذف السؤال')}</button></ExamsPress>
        </div>
      </fieldset>)}
      {qsList.length === 0 && <div className="soft-card p-5 mb-4 text-center">
        <p className="font-extrabold mb-3">{tx('لا توجد أسئلة بعد — اضغط أضف سؤالًا للبدء')}</p>
        <ExamsPress className="inline-block"><button type="button" className="btn btn-soft min-h-12" onClick={() => setQsList([blankQ()])}><Plus size={16} strokeWidth={1.5} aria-hidden/>{tx('أضف سؤالًا')}</button></ExamsPress>
      </div>}
      </div></ExamsProgress>}
      {validationError && qsList.some(q => q.question_text.trim()) &&
        <p role="alert" className="alert-mono p-4 mb-4 font-bold">{validationError}</p>}
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? ExamsSuccess : ExamsError} ExitMoment={ExamsExit}>{tx(msg.text)}</DismissibleNotice>}
      <div className="sticky-above-dock mt-2 flex flex-wrap items-center gap-2">
        {editId ? <>
          <ExamsPress className="flex-1">
            <button type="button" disabled={busy || titleMissing}
              className="btn btn-primary w-full min-h-12"
              onClick={() => void saveEdits()}>{tx('حفظ التعديلات')}</button>
          </ExamsPress>
          <OverflowMenu label={tx('إجراءات الامتحان')} items={[
            { label: 'حفظ كمسودة', onSelect: () => void act('draft') },
            { label: 'جدولة', onSelect: () => void act('scheduled') },
            { label: 'نشر الآن', onSelect: () => void act('published') },
          ]}/>
        </> : <>
          {actionBtn('draft', 'حفظ كمسودة')}
          {actionBtn('scheduled', 'جدولة')}
          {actionBtn('published', 'نشر الآن', true)}
        </>}
      </div>
    </form></div></ExamsEnter>
}

/* ---------- Printable group sheet + student QR cards ---------- */
interface Sheet { group: Row; students: Row[]; session_dates: string[]; attendance: Record<string, Record<string, string>>; exams: Row[] }
export function PrintSheets() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const [groupId, setGroupId] = useState('')
  const sheet = useApi<Sheet>(orgId && groupId ? `/teacher/groups/${groupId}/print-sheet${qs({ organization_id: orgId })}` : null)
  const [qr, setQr] = useState<Row | null>(null); const [msg, setMsg] = useState<string | null>(null)
  async function showQr(studentId: unknown) {
    try { setQr(await api<Row>(`/students/${String(studentId)}/qr${qs({ organization_id: orgId })}`)) }
    catch (e) { setMsg(err(e)) }
  }
  const d = groupId && sheet.data?.group && Array.isArray(sheet.data.students) ? sheet.data : null
  return <GroupsEnter><div><PageHead title={tx('كشف المجموعة')} sub={tx('الحضور والدرجات وبطاقات QR')} />
    <div className="print:hidden"><GroupSelect value={groupId} onChange={setGroupId} /></div>
    <States loading={sheet.loading && !!groupId} error={sheet.errorObj ?? sheet.error} empty={!groupId} reload={() => void sheet.reload()}
      moments={{ loading: GroupsLoading, error: GroupsError, empty: GroupsEmpty }}>
      {d && <div>
        <GroupsHighlight><HeroCard label={nameOr(d.group.name, tx('المجموعة'))} value={countLabel(d.students.length, studentsAr, ['No students', '1 student', 'students'], lang)}><div>{tx('في كشف المجموعة')}</div></HeroCard></GroupsHighlight>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="text-start py-2">{tx('الطالب')}</th><th>{tx('الرمز')}</th>
            {d.session_dates.map(s => <th key={s}>{s.slice(5)}</th>)}
            {d.exams.map(x => <th key={String(x.exam_id)}>{text(x.title)}</th>)}<th className="print:hidden">QR</th></tr></thead>
          <tbody>{d.students.map(s => <tr key={String(s.student_id)} className="rowline">
            <td className="py-2 font-bold">{nameOr(s.full_name, tx('طالب بدون اسم'))}</td><td><Bidi>{text(s.code)}</Bidi></td>
            {d.session_dates.map(dt => { const mark = d.attendance[String(s.student_id)]?.[dt]
              return <td key={dt}>{mark === 'present'
                ? <Check size={16} strokeWidth={1.5} role="img" aria-label={tx('حاضر')}/>
                : mark ? <X size={16} strokeWidth={1.5} role="img" aria-label={tx('غائب')}/>
                : <Minus size={16} role="img" aria-label={tx('لم يُسجّل')}/>}</td> })}
            {d.exams.map(x => <td key={String(x.exam_id)}>{text((x.marks as Row)?.[String(s.student_id)])}</td>)}
            <td className="print:hidden"><QrPress className="inline-block"><button className="btn btn-soft !px-3" onClick={() => void showQr(s.student_id)}>QR</button></QrPress></td>
          </tr>)}</tbody></table></div>
        {qr && <QrHighlight className="mt-4"><div className="rounded-3xl soft-card p-5 text-center">
          <div className="font-extrabold mb-2">{nameOr(qr.full_name, tx('طالب بدون اسم'))} · <Bidi>{text(qr.code)}</Bidi></div>
          <div dangerouslySetInnerHTML={{ __html: String(qr.qr_svg ?? '') }} /></div></QrHighlight>}
        {msg && <DismissibleNotice className="mt-3 soft-card p-4 font-bold flex items-center gap-3"
          onClose={() => setMsg(null)} Moment={QrError} ExitMoment={QrExit}>{msg}</DismissibleNotice>}
        <GroupsPress className="mt-4 print:hidden"><button className="btn btn-primary w-full" onClick={() => window.print()}>{tx('طباعة الكشف')}</button></GroupsPress>
      </div>}
    </States></div></GroupsEnter>
}

/* ---------- Bulk student import (file + paste contacts) ---------- */
export function BulkImport() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(''); const [grade, setGrade] = useState('prep1')
  async function upload(file: File) {
    const fd = new FormData(); fd.append('file', file); setBusy(true)
    try {
      const r = await api<Row>(`/students/import${qs({ organization_id: orgId })}`, { method: 'POST', formData: fd })
      setMsg({ text: `${tx('تم استيراد')} ${countLabel(Number(r.created ?? r.imported ?? 0), studentsAr, ['No students', '1 student', 'students'], lang)}`, ok: true })
    } catch (e) { setMsg({ text: err(e), ok: false }) } finally { setBusy(false) }
  }
  async function importPaste() {
    const rows = paste.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const [full_name, phone, parent_phone] = l.split(/[,\t]/).map(s => s?.trim())
      return { full_name, phone: phone || undefined, parent_phone: parent_phone || undefined }
    })
    if (!rows.length) { setMsg({ text: 'الصق أسماء الطلاب أولًا', ok: false }); return }
    setBusy(true)
    try {
      const preview = await api<Row>(`/students/contacts/preview${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { rows, default_grade_level: grade } })
      const r = await api<Row>(`/students/contacts/import${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { rows, default_grade_level: grade } })
      void preview
      setMsg({ text: `${tx('تم استيراد')} ${countLabel(Number(r.created ?? r.imported ?? rows.length), studentsAr, ['No students', '1 student', 'students'], lang)}`, ok: true })
    } catch (e) { setMsg({ text: err(e), ok: false }) } finally { setBusy(false) }
  }
  return <UploadEnter><div><PageHead title={tx('استيراد الطلاب')} sub={tx('ملف CSV أو Excel، أو لصق الأسماء')} />
    <UploadHighlight><HeroCard label={tx('الاستيراد الجماعي')} value="CSV"><div>{tx('أعمدة الملف: الاسم، الصف، هاتف الطالب، هاتف ولي الأمر')}</div></HeroCard></UploadHighlight>
    <UploadProgress><Field label={tx('ملف الطلاب')}><FileInput accept=".csv,.xlsx,.xls" onFile={f => void upload(f)}/></Field></UploadProgress>
    <Field label={tx('الصف الافتراضي للصق')}><select className="input" value={grade} onChange={e => setGrade(e.target.value)}>
      {GRADE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></Field>
    <Field label={tx('الصق: الاسم، هاتف الطالب، هاتف ولي الأمر (سطر لكل طالب)')}>
      <textarea dir="auto" className="input min-h-36" value={paste} onChange={e => setPaste(e.target.value)} /></Field>
    {busy
      ? <UploadLoading><button className="btn btn-primary w-full" disabled>{tx('جارٍ الاستيراد…')}</button></UploadLoading>
      : <UploadPress><button className="btn btn-primary w-full" onClick={() => void importPaste()}>{tx('معاينة واستيراد')}</button></UploadPress>}
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3 break-words"
      onClose={() => setMsg(null)} Moment={msg.ok ? UploadSuccess : UploadError} ExitMoment={UploadExit}>{tx(msg.text)}</DismissibleNotice>}<PushSubscribe/></div></UploadEnter>
}

/* ---------- WhatsApp settings (own number, addon, templates) ---------- */
export function WhatsAppSettings() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const cfg = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp` : null)
  const addon = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp/addon` : null)
  const [form, setForm] = useState({ phone_number_id: '', waba_id: '', display_number: '', access_token: '' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  async function act(path: string, body?: unknown) {
    try { await api(`/organizations/${orgId}/whatsapp${path}`, { method: 'POST', body }); setMsg({ text: 'تم', ok: true }); await cfg.reload(); await addon.reload() }
    catch (e) { setMsg({ text: err(e), ok: false }) }
  }
  const templates = Array.isArray(cfg.data?.templates) ? cfg.data.templates as Row[] : []
  return <WhatsAppEnter><div><PageHead title={tx('إعدادات واتساب')} sub={tx('الإرسال من رقمك الخاص، والأتمتة إضافة مدفوعة')} />
    <WhatsAppHighlight><HeroCard label={tx('حالة الاتصال')} value={text(cfg.data?.status) || 'غير متصل'}>
      {Boolean(cfg.data?.display_number || addon.data?.status) &&
        <WhatsAppIdle className="inline-block"><div>
          {cfg.data?.display_number ? <>{tx('الرقم:')} <Bidi>{text(cfg.data.display_number)}</Bidi></> : null}
          {cfg.data?.display_number && addon.data?.status ? ' · ' : ''}
          {addon.data?.status ? `${tx('الإضافة:')} ${text(addon.data.status, lang)}` : ''}
        </div></WhatsAppIdle>}</HeroCard></WhatsAppHighlight>
    <States loading={cfg.loading} error={cfg.errorObj ?? cfg.error} reload={() => void cfg.reload()}
      moments={{ loading: WhatsAppLoading, error: WhatsAppError }}>
      <form onSubmit={e => { e.preventDefault(); void act('/connect/manual', form) }} className="rounded-3xl soft-card p-5 mb-5">
        <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">{tx('ربط الرقم عبر Meta')}</h2></SettingsHighlight>
        <Field label={tx('معرّف رقم الهاتف (Phone Number ID)')}><input className="input" required dir="ltr" value={form.phone_number_id} onChange={e => setForm({ ...form, phone_number_id: e.target.value })} /></Field>
        <Field label={tx('معرّف حساب واتساب (WABA ID)')}><input className="input" dir="ltr" value={form.waba_id} onChange={e => setForm({ ...form, waba_id: e.target.value })} /></Field>
        <Field label={tx('الرقم الظاهر')}><input className="input" dir="ltr" inputMode="tel" value={form.display_number} onChange={e => setForm({ ...form, display_number: e.target.value })} /></Field>
        <Field label={tx('رمز الوصول (Access Token)، ولا يظهر بعد الحفظ')}><input className="input" dir="ltr" type="password" required value={form.access_token} onChange={e => setForm({ ...form, access_token: e.target.value })} /></Field>
        <FormsPress><button className="btn btn-primary w-full">{tx('ربط الرقم')}</button></FormsPress></form>
      <div className="flex flex-wrap gap-2 mb-5">
        <WhatsAppPress className="inline-block"><button className="btn btn-soft" onClick={() => void act('/test-status')}>{tx('اختبار الاتصال')}</button></WhatsAppPress>
        <span className="chip" role="note">{tx('أتمتة واتساب قيد التطوير — الإرسال اليدوي متاح الآن')}</span>
        <WhatsAppPress className="inline-block"><button className="btn btn-soft" onClick={() => void act('/disconnect')}>{tx('فصل الرقم')}</button></WhatsAppPress>
      </div>
      <h2 className="text-xl font-extrabold mb-2">{tx('القوالب')}</h2>
      {templates.length === 0
        ? <WhatsAppEmpty><EmptyState title="لا قوالب بعد" body="القوالب المعتمدة من واتساب ستظهر هنا. اختبر الاتصال أولًا للتأكد من ربط الرقم."/></WhatsAppEmpty>
        : <WhatsAppProgress><div>{templates.map((t, i) => <div key={i} className="rowline py-3 flex justify-between">
            <span className="font-bold">{nameOr(t.name, tx('قالب'))}</span><StatusChip value={t.status}/></div>)}</div></WhatsAppProgress>}
      {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3"
        onClose={() => setMsg(null)} Moment={msg.ok ? WhatsAppSuccess : WhatsAppError} ExitMoment={WhatsAppExit}>{tx(msg.text)}</DismissibleNotice>}
    </States></div></WhatsAppEnter>
}

/* ---------- Leaderboard / champion ---------- */
export function Leaderboard() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const [groupId, setGroupId] = useState('')
  const board = useApi<Row>(orgId ? `/leaderboard${qs({ organization_id: orgId, group_id: groupId || undefined, days: 7 })}` : null)
  const raw = (board.data?.entries ?? board.data?.items ?? board.data?.leaderboard ?? []) as Row[]
  const rows = Array.isArray(raw) ? raw : []
  const champ = rows[0]
  return <LeaderboardEnter><div><PageHead title={tx('بطل الأسبوع')} sub={lang === 'en' ? `Top students over the last ${countLabel(7, daysAr, ['No days', '1 day', 'days'], lang)}` : `أعلى الطلاب خلال ${daysAr(7)} الماضية`} />
    {champ && <ChampionEntrance name={nameOr(champ.full_name ?? champ.name, 'طالب بدون اسم')} title={tx('بطل الأسبوع')}
      pointsLabel={countLabel(Number(champ.points ?? champ.score ?? 0), pointsAr, ['No points', '1 point', 'points'], lang)} />}
    <Float><GroupSelect value={groupId} onChange={setGroupId} /></Float>
    <States loading={board.loading} error={board.errorObj ?? board.error} empty={rows.length === 0} reload={() => void board.reload()}
      moments={{ loading: LeaderboardLoading, error: LeaderboardError, empty: LeaderboardEmpty }}>
      <ListsEnter><div className="grid gap-3">{rows.map((r, i) => {
        const row = <div className="row-card p-4 flex items-center gap-3">
          {i === 0
            ? <StampIn className="inline-block"><span aria-hidden className="h-11 w-11 rounded-full grid place-items-center font-black bg-ink text-white">{i + 1}</span></StampIn>
            : <span aria-hidden className="h-11 w-11 rounded-full grid place-items-center font-black bg-white text-ink">{i + 1}</span>}
          <span className="font-extrabold flex-1 truncate">{nameOr(r.full_name ?? r.name, tx('طالب بدون اسم'))}</span>
          <LeaderboardProgress className="inline-block"><span className="status status-info">{countLabel(Number(r.points ?? r.score ?? 0), pointsAr, ['No points', '1 point', 'points'], lang)}</span></LeaderboardProgress></div>
        return i === 0
          ? <LeaderboardHighlight key={String(r.student_id ?? r.id ?? i)}>{row}</LeaderboardHighlight>
          : <div key={String(r.student_id ?? r.id ?? i)}>{row}</div>
      })}</div></ListsEnter>
    </States></div></LeaderboardEnter>
}
/* ---------- Branches ---------- */
export function Branches() {
  const { orgId } = useAuth(); const { tx, lang } = useLang()
  const list = useApi<Page<Row>>(orgId ? `/organizations/${orgId}/branches?per_page=50` : null)
  const [form, setForm] = useState({ name: '', address: '', phone: '' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  async function add(e: React.FormEvent) { e.preventDefault()
    try { await api(`/organizations/${orgId}/branches`, { method: 'POST', body: form }); setMsg({ text: 'تمت إضافة الفرع', ok: true }); setForm({ name: '', address: '', phone: '' }); await list.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }) } }
  async function del(id: unknown) {
    try { await api(`/organizations/${orgId}/branches/${String(id)}`, { method: 'DELETE' }); await list.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }) } }
  const rows = list.data?.items ?? []
  return <AdminEnter><div><PageHead title={tx('فروع المنظمة')} sub={tx('كل فرع بطلابه ومجموعاته')} />
    <AdminHighlight><HeroCard label={tx('إجمالي الفروع')} value={countLabel(list.data?.total ?? rows.length, branchesAr, ['No branches', '1 branch', 'branches'], lang)}/></AdminHighlight>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <Field label={tx('اسم الفرع')}><input className="input" dir="auto" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label={tx('العنوان')}><input className="input" dir="auto" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></Field>
      <Field label={tx('الهاتف')}><input className="input" dir="ltr" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AdminSuccess : AdminError} ExitMoment={AdminExit}>{tx(msg.text)}</DismissibleNotice>}
      <AdminPress><button className="btn btn-primary w-full">{tx('إضافة فرع')}</button></AdminPress></form>
    <States loading={list.loading} error={list.errorObj ?? list.error} empty={rows.length === 0} reload={() => void list.reload()}
      moments={{ loading: AdminLoading, error: AdminError, empty: AdminEmpty }}>
      <ListsEnter><div>{rows.map(r => <div key={String(r.id)} className="rowline py-3 flex justify-between items-center gap-3">
        <span><b>{nameOr(r.name, tx('فرع بدون اسم'))}</b><span className="text-muted">{r.address ? ` · ${text(r.address)}` : ''}{r.phone ? <> · <Bidi>{text(r.phone)}</Bidi></> : ''}</span></span>
        <AdminPress className="inline-block"><button className="btn btn-soft !px-3" onClick={() => void del(r.id)}>{tx('حذف')}</button></AdminPress></div>)}</div></ListsEnter>
    </States></div></AdminEnter>
}
/* ---------- Exports + 2FA + push status ---------- */
// Batch D: full 2FA enrollment. The secret, QR and recovery codes
// exist in component state ONLY between enroll and confirm — shown
// once, downloadable, then dropped; reopening the screen can never
// re-display them (status endpoint carries no secrets).
export function ExportsSecurity() {
  const { orgId } = useAuth(); const { tx } = useLang()
  const twofa = useApi<Row>('/auth/2fa/status')
  const push = useApi<Row>(orgId ? `/smart/push/status${qs({ organization_id: orgId })}` : null)
  const [pw, setPw] = useState(''); const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [enroll, setEnroll] = useState<{ secret: string; qr_svg: string; recovery_codes: string[] } | null>(null)
  const enabled = twofa.data?.enabled === true
  const pending = twofa.data?.pending === true
  async function startEnroll(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMsg(null)
    try { const r = await api<Row>('/auth/2fa/enroll', { method: 'POST', body: { password: pw } })
      // Raw strings, NOT text(): the formatter hides code-like
      // values, which would blank the one-time secret/codes.
      setEnroll({ secret: String(r.secret ?? ''), qr_svg: String(r.qr_svg ?? ''),
        recovery_codes: Array.isArray(r.recovery_codes) ? r.recovery_codes.map(c => String(c)) : [] })
      setPw(''); await twofa.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }) } finally { setBusy(false) } }
  async function confirm(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMsg(null)
    try { await api('/auth/2fa/confirm', { method: 'POST', body: { code } })
      setEnroll(null); setCode('')
      setMsg({ text: 'تم تفعيل التحقق بخطوتين. سيُطلب رمز التحقق عند كل تسجيل دخول.', ok: true })
      await twofa.reload() }
    catch (ex) { setMsg({ text: 'رمز التحقق غير صحيح. تأكد من تطبيق المصادقة وحاول مرة أخرى.', ok: false }); void ex }
    finally { setBusy(false) } }
  async function disable(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMsg(null)
    try { await api('/auth/2fa/disable', { method: 'POST', body: { password: pw, code } })
      setPw(''); setCode('')
      setMsg({ text: 'تم تعطيل التحقق بخطوتين، وأُلغيت أكواد الاسترداد.', ok: true })
      await twofa.reload() }
    catch (ex) { setMsg({ text: 'كلمة المرور أو رمز التحقق غير صحيح.', ok: false }); void ex }
    finally { setBusy(false) } }
  function downloadCodes() {
    if (!enroll) return
    const blob = new Blob([enroll.recovery_codes.join('\n') + '\n'], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = 'be-brand-recovery-codes.txt'; a.click()
    URL.revokeObjectURL(a.href) }
  return <ReportsEnter><div><PageHead title={tx('التصدير والأمان')} sub={tx('تصدير البيانات وحماية الحساب')} />
    <ReportsHighlight><HeroCard label={tx('التحقق بخطوتين')} value={enabled ? tx('مفعّل') : tx('غير مفعّل')}>
      <ReportsIdle className="inline-block"><div>{tx('إشعارات المتصفح:')} {push.data?.enabled == null ? tx('غير مفعّلة') : text(push.data.enabled)}</div></ReportsIdle></HeroCard></ReportsHighlight>
    <ReportsProgress><div className="flex flex-wrap gap-2 mb-5">
      <ReportsPress className="inline-block"><a className="btn btn-primary" href={`/api/v1/students/export${qs({ organization_id: orgId })}`}>{tx('تصدير الطلاب')}</a></ReportsPress>
      <ReportsPress className="inline-block"><a className="btn btn-soft" href={`/api/v1/org-export.xlsx${qs({ organization_id: orgId })}`}>{tx('تصدير المنظمة Excel')}</a></ReportsPress>
    </div></ReportsProgress>
    {enroll ? <SettingsEnter><div className="rounded-3xl soft-card p-5 mb-4">
      <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">{tx('امسح الرمز بتطبيق المصادقة')}</h2></SettingsHighlight>
      <div className="grid place-items-center mb-4" role="img" aria-label={tx('رمز QR للتحقق بخطوتين')}
        dangerouslySetInnerHTML={{ __html: enroll.qr_svg }}/>
      <p className="font-semibold mb-2">{tx('أو أدخل هذا المفتاح يدويًا في التطبيق:')}</p>
      <p dir="ltr" className="font-mono font-bold break-all mb-4">{enroll.secret}</p>
      <h3 className="text-lg font-extrabold mb-2">{tx('أكواد الاسترداد')}</h3>
      <p className="font-semibold mb-3">{tx('احفظ هذه الأكواد في مكان آمن. تظهر مرة واحدة فقط، وكل كود يُستخدم مرة واحدة عند فقدان التطبيق.')}</p>
      <ul dir="ltr" className="grid grid-cols-2 gap-2 font-mono font-bold mb-4">
        {enroll.recovery_codes.map(c => <li key={c} className="soft-card p-3 text-center">{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2 mb-4">
        <SettingsPress className="inline-block"><button type="button" className="btn btn-soft" onClick={downloadCodes}>{tx('تنزيل الأكواد')}</button></SettingsPress>
        <SettingsPress className="inline-block"><button type="button" className="btn btn-soft"
          onClick={() => { void navigator.clipboard?.writeText(enroll.recovery_codes.join('\n'))
            setMsg({ text: 'تم نسخ أكواد الاسترداد.', ok: true }) }}>{tx('نسخ الأكواد')}</button></SettingsPress>
      </div>
      <form onSubmit={confirm}>
        <Field label={tx('رمز التأكيد من التطبيق')}><input className="input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={e => setCode(e.target.value)} /></Field>
        <SettingsPress><button className="btn btn-primary w-full" disabled={busy}>{tx('تأكيد وتفعيل')}</button></SettingsPress>
      </form></div></SettingsEnter>
    : enabled ? <SettingsEnter><form onSubmit={disable} className="rounded-3xl soft-card p-5 mb-4">
      <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">{tx('تعطيل التحقق بخطوتين')}</h2></SettingsHighlight>
      <p className="font-semibold mb-4">{tx('التعطيل يتطلب كلمة المرور ورمز تحقق صحيحًا، ويُلغي أكواد الاسترداد.')}</p>
      <Field label={tx('كلمة المرور')}><PasswordInput required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <Field label={tx('رمز التحقق')}><input className="input" dir="ltr" autoComplete="one-time-code" required value={code} onChange={e => setCode(e.target.value)} /></Field>
      <SettingsPress><button className="btn btn-primary w-full" disabled={busy}>{tx('تعطيل التحقق بخطوتين')}</button></SettingsPress>
    </form></SettingsEnter>
    : <SettingsEnter><form onSubmit={startEnroll} className="rounded-3xl soft-card p-5 mb-4">
      <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">{tx('تفعيل التحقق بخطوتين')}</h2></SettingsHighlight>
      <p className="font-semibold mb-4">{tx(pending
        ? 'بدأت التفعيل من قبل ولم تؤكده. ابدأ من جديد للحصول على رمز وأكواد جديدة.'
        : 'حماية إضافية لحسابك: رمز من تطبيق المصادقة عند كل تسجيل دخول.')}</p>
      <Field label={tx('كلمة المرور')}><PasswordInput required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <SettingsPress><button className="btn btn-primary w-full" disabled={busy}>{tx('بدء التفعيل')}</button></SettingsPress>
    </form></SettingsEnter>}
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3 break-words"
      onClose={() => setMsg(null)} Moment={msg.ok ? ReportsSuccess : ReportsError} ExitMoment={ReportsExit}>{tx(msg.text)}</DismissibleNotice>}<PushSubscribe/></div></ReportsEnter>
}
