import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { GRADE_OPTIONS, nameOr, num, text } from '../lib/format'
import { Check, Minus, Plus, X } from 'lucide-react'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, Bidi, StatusChip, DismissibleNotice } from '../components/ui'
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
import { AdminIdle } from '../motion/domains/admin/AdminIdle'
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
  const { groups } = useGroups()
  return <Field label="المجموعة"><select className="input" value={value} onChange={e => onChange(e.target.value)} required>
    <option value="">اختر مجموعة…</option>
    {groups.map(g => <option key={String(g.id)} value={String(g.id)}>{text(g.name)}</option>)}
  </select></Field>
}

/* ---------- QR attendance scan (camera + manual fallback) ---------- */
export function QrScan() {
  const { orgId } = useAuth()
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
      setMsg({ text: r.already_recorded ? `مسجل من قبل: ${text(r.full_name)}` : `تم تسجيل حضور ${text(r.full_name)}`, ok: true })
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
    } catch { setScanning(false); setMsg({ text: 'الكاميرا غير متاحة — الصق كود الطالب يدويًا تحت', ok: false }) }
  }
  return <QrEnter><div><PageHead title="امسح وسجل الحضور" sub="QR الطالب أو الكود يدويًا" />
    <QrHighlight><HeroCard label="حضور بالمسح" value="QR"><div>كل مسحة تسجل طالب واحد، والتكرار لا يضاعف السجل</div></HeroCard></QrHighlight>
    <GroupSelect value={groupId} onChange={setGroupId} />
    <div id="qr-reader" className="rounded-3xl overflow-hidden soft-card min-h-40 mb-4" />
    {scanning
      ? <QrLoading className="mb-4"><p className="font-bold text-center">جاري المسح… وجّه الكاميرا لكود الطالب</p></QrLoading>
      : <QrPress className="mb-4"><button className="btn btn-primary w-full" onClick={() => void startCamera()}>تشغيل الكاميرا</button></QrPress>}
    <form onSubmit={e => { e.preventDefault(); void submit(payload) }}>
      <FormsHighlight><Field label="كود QR يدويًا"><input className="input" value={payload} onChange={e => setPayload(e.target.value)} required /></Field></FormsHighlight>
      <QrPress><button className="btn btn-soft w-full">تسجيل الحضور</button></QrPress></form>
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3"
      onClose={() => setMsg(null)} Moment={msg.ok ? QrSuccess : QrError} ExitMoment={QrExit}>{msg.text}</DismissibleNotice>}</div></QrEnter>
}

/* ---------- MCQ editor (create + replace questions) ---------- */
interface Q { question_text: string; options: string[]; correct_option: number }
const blankQ = (): Q => ({ question_text: '', options: ['', '', '', ''], correct_option: 0 })
export function McqEditor() {
  const { orgId } = useAuth()
  const [title, setTitle] = useState(''); const [marks, setMarks] = useState('30')
  const [groupId, setGroupId] = useState(''); const [qsList, setQsList] = useState<Q[]>([blankQ()])
  const [mode, setMode] = useState('mcq'); const [formsUrl, setFormsUrl] = useState(''); const [timeLimit, setTimeLimit] = useState('')
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const exams = useApi<Page<Row>>(orgId ? `/exams${qs({ organization_id: orgId, per_page: 50 })}` : null)
  const [editId, setEditId] = useState('')
  async function loadQuestions(id: string) {
    setEditId(id); if (!id) return
    try {
      const r = await api<{ questions: Q[] }>(`/exams/${id}/questions${qs({ organization_id: orgId })}`)
      setQsList(r.questions.length ? r.questions : [blankQ()]); setMsg({ text: 'تم تحميل الأسئلة — عدّل واحفظ', ok: true })
    } catch (e) { setMsg({ text: err(e), ok: false }) }
  }
  const valid = qsList.every(q => q.question_text.trim() && q.options.filter(o => o.trim()).length >= 2)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const questions = qsList.map(q => ({ ...q, options: q.options.map(o => o.trim()).filter(Boolean),
      correct_option: Math.min(q.correct_option, q.options.filter(o => o.trim()).length - 1) }))
    try {
      if (editId) {
        await api(`/exams/${editId}/questions${qs({ organization_id: orgId })}`, { method: 'PUT', body: { questions } })
        setMsg({ text: 'تم حفظ الأسئلة', ok: true })
      } else {
        await api(`/exams${qs({ organization_id: orgId })}`, { method: 'POST',
          body: { title, total_marks: Number(marks), group_id: groupId || null, mode,
            forms_url: mode === 'forms' ? formsUrl.trim() : null,
            time_limit_minutes: timeLimit ? Number(timeLimit) : null,
            questions: mode === 'mcq' ? questions : null } })
        setMsg({ text: 'تم إنشاء الامتحان', ok: true }); await exams.reload()
      }
    } catch (ex) { setMsg({ text: err(ex), ok: false }) }
  }
  return <ExamsEnter><div><PageHead title="حرر أسئلة الامتحان" sub="اختيار من متعدد وتصحيح تلقائي" />
    <ExamsHighlight><HeroCard label="أسئلة" value={String(qsList.length)}><div>علّم الإجابة الصحيحة لكل سؤال</div></HeroCard></ExamsHighlight>
    <Field label="تعديل امتحان موجود (اختياري)"><select className="input" value={editId} onChange={e => void loadQuestions(e.target.value)}>
      <option value="">امتحان جديد…</option>
      {(exams.data?.items ?? []).map(x => <option key={String(x.id)} value={String(x.id)}>{text(x.title)}</option>)}
    </select></Field>
    <form onSubmit={save}>
      {!editId && <><Field label="عنوان الامتحان"><input className="input" required value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label="الدرجة الكلية"><input className="input" type="number" min="1" required value={marks} onChange={e => setMarks(e.target.value)} /></Field>
      <GroupSelect value={groupId} onChange={setGroupId} />
      <Field label="نوع الامتحان"><select className="input" value={mode} onChange={e => setMode(e.target.value)}>
        <option value="mcq">اختيار من متعدد داخل التطبيق</option>
        <option value="forms">Google Forms</option>
        <option value="manual">درجات يدوية</option></select></Field>
      {mode === 'forms' && <Field label="رابط Google Forms"><input className="input" required type="url"
        placeholder="https://docs.google.com/forms/…" value={formsUrl} onChange={e => setFormsUrl(e.target.value)} /></Field>}
      <Field label="مدة الامتحان بالدقائق (اختياري)"><input className="input" type="number" min="1" max="600"
        value={timeLimit} onChange={e => setTimeLimit(e.target.value)} /></Field></>}
      <ExamsProgress><div>{qsList.map((q, i) => <fieldset key={i} className="soft-card p-4 mb-4">
        <legend className="font-extrabold px-2">سؤال {i + 1}</legend>
        <Field label="نص السؤال"><input className="input" required value={q.question_text}
          onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, question_text: e.target.value } : x))} /></Field>
        {q.options.map((o, k) => <div key={k} className="flex items-center gap-2 mb-2">
          <input type="radio" name={`correct-${i}`} aria-label={`الإجابة الصحيحة ${k + 1}`} checked={q.correct_option === k}
            onChange={() => setQsList(qsList.map((x, j) => j === i ? { ...x, correct_option: k } : x))} />
          <input className="input" placeholder={`اختيار ${k + 1}`} value={o}
            onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, options: x.options.map((y, m) => m === k ? e.target.value : y) } : x))} />
        </div>)}
        {qsList.length > 1 && <ExamsPress className="inline-block"><button type="button" className="btn btn-soft" onClick={() => setQsList(qsList.filter((_, j) => j !== i))}>حذف السؤال</button></ExamsPress>}
      </fieldset>)}</div></ExamsProgress>
      <ExamsPress className="mb-3"><button type="button" className="btn btn-soft w-full" onClick={() => setQsList([...qsList, blankQ()])}><Plus size={18} strokeWidth={2.5} aria-hidden/>سؤال جديد</button></ExamsPress>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? ExamsSuccess : ExamsError} ExitMoment={ExamsExit}>{msg.text}</DismissibleNotice>}
      <FormsPress><button className="btn btn-primary w-full" disabled={mode === 'mcq' && !editId ? !valid : mode === 'forms' && !formsUrl.trim()}>{editId ? 'حفظ الأسئلة' : 'إنشاء الامتحان'}</button></FormsPress>
    </form></div></ExamsEnter>
}

/* ---------- Printable group sheet + student QR cards ---------- */
interface Sheet { group: Row; students: Row[]; session_dates: string[]; attendance: Record<string, Record<string, string>>; exams: Row[] }
export function PrintSheets() {
  const { orgId } = useAuth()
  const [groupId, setGroupId] = useState('')
  const sheet = useApi<Sheet>(orgId && groupId ? `/teacher/groups/${groupId}/print-sheet${qs({ organization_id: orgId })}` : null)
  const [qr, setQr] = useState<Row | null>(null); const [msg, setMsg] = useState<string | null>(null)
  async function showQr(studentId: unknown) {
    try { setQr(await api<Row>(`/students/${String(studentId)}/qr${qs({ organization_id: orgId })}`)) }
    catch (e) { setMsg(err(e)) }
  }
  const d = groupId && sheet.data?.group && Array.isArray(sheet.data.students) ? sheet.data : null
  return <GroupsEnter><div><PageHead title="اطبع كشف المجموعة" sub="حضور ودرجات وكروت QR" />
    <div className="print:hidden"><GroupSelect value={groupId} onChange={setGroupId} /></div>
    <States loading={sheet.loading && !!groupId} error={sheet.error} empty={!groupId} reload={() => void sheet.reload()}
      moments={{ loading: GroupsLoading, error: GroupsError, empty: GroupsEmpty }}>
      {d && <div>
        <GroupsHighlight><HeroCard label={text(d.group.name)} value={String(d.students.length)}><div>طالب في الكشف</div></HeroCard></GroupsHighlight>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="text-start py-2">الطالب</th><th>الكود</th>
            {d.session_dates.map(s => <th key={s}>{s.slice(5)}</th>)}
            {d.exams.map(x => <th key={String(x.exam_id)}>{text(x.title)}</th>)}<th className="print:hidden">QR</th></tr></thead>
          <tbody>{d.students.map(s => <tr key={String(s.student_id)} className="rowline">
            <td className="py-2 font-bold">{nameOr(s.full_name, 'طالب بدون اسم')}</td><td><Bidi>{text(s.code)}</Bidi></td>
            {d.session_dates.map(dt => { const mark = d.attendance[String(s.student_id)]?.[dt]
              return <td key={dt}>{mark === 'present'
                ? <Check size={17} strokeWidth={2.6} role="img" aria-label="حاضر"/>
                : mark ? <X size={17} strokeWidth={2.6} role="img" aria-label="غائب"/>
                : <Minus size={17} role="img" aria-label="لم يُسجّل"/>}</td> })}
            {d.exams.map(x => <td key={String(x.exam_id)}>{text((x.marks as Row)?.[String(s.student_id)])}</td>)}
            <td className="print:hidden"><QrPress className="inline-block"><button className="btn btn-soft !px-3" onClick={() => void showQr(s.student_id)}>QR</button></QrPress></td>
          </tr>)}</tbody></table></div>
        {qr && <QrHighlight className="mt-4"><div className="rounded-3xl soft-card p-5 text-center">
          <div className="font-extrabold mb-2">{nameOr(qr.full_name, 'طالب بدون اسم')} · <Bidi>{text(qr.code)}</Bidi></div>
          <div dangerouslySetInnerHTML={{ __html: String(qr.qr_svg ?? '') }} /></div></QrHighlight>}
        {msg && <DismissibleNotice className="mt-3 soft-card p-4 font-bold flex items-center gap-3"
          onClose={() => setMsg(null)} Moment={QrError} ExitMoment={QrExit}>{msg}</DismissibleNotice>}
        <GroupsPress className="mt-4 print:hidden"><button className="btn btn-primary w-full" onClick={() => window.print()}>طباعة الكشف</button></GroupsPress>
      </div>}
    </States></div></GroupsEnter>
}

/* ---------- Bulk student import (file + paste contacts) ---------- */
export function BulkImport() {
  const { orgId } = useAuth()
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(''); const [grade, setGrade] = useState('prep1')
  async function upload(file: File) {
    const fd = new FormData(); fd.append('file', file); setBusy(true)
    try {
      const r = await api<Row>(`/students/import${qs({ organization_id: orgId })}`, { method: 'POST', formData: fd })
      setMsg({ text: `تم استيراد ${text(r.created)} طالب`, ok: true })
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
      setMsg({ text: `معاينة: ${JSON.stringify(preview).slice(0, 120)} — نتيجة الاستيراد: ${JSON.stringify(r).slice(0, 160)}`, ok: true })
    } catch (e) { setMsg({ text: err(e), ok: false }) } finally { setBusy(false) }
  }
  return <UploadEnter><div><PageHead title="استورد طلابك مرة واحدة" sub="ملف CSV/Excel أو لصق أسماء" />
    <UploadHighlight><HeroCard label="استيراد جماعي" value="CSV"><div>الملف: الاسم، الصف، هاتف الطالب، هاتف ولي الأمر</div></HeroCard></UploadHighlight>
    <UploadProgress><Field label="ملف الطلاب"><input className="input" type="file" accept=".csv,.xlsx,.xls"
      onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }} /></Field></UploadProgress>
    <Field label="الصف الافتراضي للصق"><select className="input" value={grade} onChange={e => setGrade(e.target.value)}>
      {GRADE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></Field>
    <Field label="الصق: الاسم، هاتف الطالب، هاتف ولي الأمر (سطر لكل طالب)">
      <textarea className="input min-h-36" value={paste} onChange={e => setPaste(e.target.value)} /></Field>
    {busy
      ? <UploadLoading><button className="btn btn-primary w-full" disabled>جاري الاستيراد…</button></UploadLoading>
      : <UploadPress><button className="btn btn-primary w-full" onClick={() => void importPaste()}>معاينة واستيراد</button></UploadPress>}
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3 break-words"
      onClose={() => setMsg(null)} Moment={msg.ok ? UploadSuccess : UploadError} ExitMoment={UploadExit}>{msg.text}</DismissibleNotice>}<PushSubscribe/></div></UploadEnter>
}

/* ---------- WhatsApp settings (own number, addon, templates) ---------- */
export function WhatsAppSettings() {
  const { orgId } = useAuth()
  const cfg = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp` : null)
  const addon = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp/addon` : null)
  const [form, setForm] = useState({ phone_number_id: '', waba_id: '', display_number: '', access_token: '' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  async function act(path: string, body?: unknown) {
    try { await api(`/organizations/${orgId}/whatsapp${path}`, { method: 'POST', body }); setMsg({ text: 'تم', ok: true }); await cfg.reload(); await addon.reload() }
    catch (e) { setMsg({ text: err(e), ok: false }) }
  }
  const templates = Array.isArray(cfg.data?.templates) ? cfg.data.templates as Row[] : []
  return <WhatsAppEnter><div><PageHead title="واتساب من رقمك أنت" sub="الإرسال اليدوي مجاني، الأتمتة إضافة مدفوعة" />
    <WhatsAppHighlight><HeroCard label="حالة الاتصال" value={text(cfg.data?.status)}>
      <WhatsAppIdle className="inline-block"><div>الرقم: <Bidi>{text(cfg.data?.display_number)}</Bidi> · الإضافة: {text(addon.data?.status)}</div></WhatsAppIdle></HeroCard></WhatsAppHighlight>
    <States loading={cfg.loading} error={cfg.error} reload={() => void cfg.reload()}
      moments={{ loading: WhatsAppLoading, error: WhatsAppError }}>
      <form onSubmit={e => { e.preventDefault(); void act('/connect/manual', form) }} className="rounded-3xl soft-card p-5 mb-5">
        <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">ربط رقمك (Meta)</h2></SettingsHighlight>
        <Field label="Phone Number ID"><input className="input" required value={form.phone_number_id} onChange={e => setForm({ ...form, phone_number_id: e.target.value })} /></Field>
        <Field label="WABA ID"><input className="input" value={form.waba_id} onChange={e => setForm({ ...form, waba_id: e.target.value })} /></Field>
        <Field label="الرقم الظاهر"><input className="input" inputMode="tel" value={form.display_number} onChange={e => setForm({ ...form, display_number: e.target.value })} /></Field>
        <Field label="Access Token (لا يظهر بعد الحفظ)"><input className="input" type="password" required value={form.access_token} onChange={e => setForm({ ...form, access_token: e.target.value })} /></Field>
        <FormsPress><button className="btn btn-primary w-full">ربط الرقم</button></FormsPress></form>
      <div className="flex flex-wrap gap-2 mb-5">
        <WhatsAppPress className="inline-block"><button className="btn btn-soft" onClick={() => void act('/test-status')}>اختبار الاتصال</button></WhatsAppPress>
        <WhatsAppPress className="inline-block"><button className="btn btn-soft" onClick={() => void act('/addon/purchase')}>شراء/تجديد الأتمتة</button></WhatsAppPress>
        <WhatsAppPress className="inline-block"><button className="btn btn-soft" onClick={() => void act('/disconnect')}>فصل الرقم</button></WhatsAppPress>
      </div>
      <h2 className="text-xl font-extrabold mb-2">القوالب</h2>
      {templates.length === 0
        ? <WhatsAppEmpty><p className="text-muted">لا قوالب معروفة بعد — اختبر الاتصال أولًا</p></WhatsAppEmpty>
        : <WhatsAppProgress><div>{templates.map((t, i) => <div key={i} className="rowline py-3 flex justify-between">
            <span className="font-bold">{nameOr(t.name, 'قالب')}</span><StatusChip value={t.status}/></div>)}</div></WhatsAppProgress>}
      {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3"
        onClose={() => setMsg(null)} Moment={msg.ok ? WhatsAppSuccess : WhatsAppError} ExitMoment={WhatsAppExit}>{msg.text}</DismissibleNotice>}
    </States></div></WhatsAppEnter>
}

/* ---------- Leaderboard / champion ---------- */
export function Leaderboard() {
  const { orgId } = useAuth()
  const [groupId, setGroupId] = useState('')
  const board = useApi<Row>(orgId ? `/leaderboard${qs({ organization_id: orgId, group_id: groupId || undefined, days: 7 })}` : null)
  const raw = (board.data?.entries ?? board.data?.items ?? board.data?.leaderboard ?? []) as Row[]
  const rows = Array.isArray(raw) ? raw : []
  const champ = rows[0]
  return <LeaderboardEnter><div><PageHead title="بطل الأسبوع" sub="أعلى الطلاب في آخر 7 أيام" />
    {champ && <ChampionEntrance name={nameOr(champ.full_name ?? champ.name, 'طالب بدون اسم')} title="بطل الأسبوع"
      pointsLabel={`${num(champ.points ?? champ.score)} نقطة`} />}
    <Float><GroupSelect value={groupId} onChange={setGroupId} /></Float>
    <States loading={board.loading} error={board.error} empty={rows.length === 0} reload={() => void board.reload()}
      moments={{ loading: LeaderboardLoading, error: LeaderboardError, empty: LeaderboardEmpty }}>
      <ListsEnter><div className="grid gap-3">{rows.map((r, i) => {
        const row = <div className="row-card p-4 flex items-center gap-3">
          {i === 0
            ? <StampIn className="inline-block"><span aria-hidden className="h-11 w-11 rounded-full grid place-items-center font-black bg-ink text-white">{i + 1}</span></StampIn>
            : <span aria-hidden className="h-11 w-11 rounded-full grid place-items-center font-black bg-white text-ink">{i + 1}</span>}
          <span className="font-extrabold flex-1 truncate">{nameOr(r.full_name ?? r.name, 'طالب بدون اسم')}</span>
          <LeaderboardProgress className="inline-block"><span className="status status-light">{num(r.points ?? r.score)} نقطة</span></LeaderboardProgress></div>
        return i === 0
          ? <LeaderboardHighlight key={String(r.student_id ?? r.id ?? i)}>{row}</LeaderboardHighlight>
          : <div key={String(r.student_id ?? r.id ?? i)}>{row}</div>
      })}</div></ListsEnter>
    </States></div></LeaderboardEnter>
}
/* ---------- Branches ---------- */
export function Branches() {
  const { orgId } = useAuth()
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
  return <AdminEnter><div><PageHead title="فروعك كلها" sub="كل فرع بطلابه ومجموعاته" />
    <AdminHighlight><HeroCard label="الفروع" value={String(list.data?.total ?? rows.length)}><AdminIdle className="inline-block"><div>إضافة وحذف من هنا</div></AdminIdle></HeroCard></AdminHighlight>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <Field label="اسم الفرع"><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="العنوان"><input className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></Field>
      <Field label="الهاتف"><input className="input" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AdminSuccess : AdminError} ExitMoment={AdminExit}>{msg.text}</DismissibleNotice>}
      <AdminPress><button className="btn btn-primary w-full">إضافة فرع</button></AdminPress></form>
    <States loading={list.loading} error={list.error} empty={rows.length === 0} reload={() => void list.reload()}
      moments={{ loading: AdminLoading, error: AdminError, empty: AdminEmpty }}>
      <ListsEnter><div>{rows.map(r => <div key={String(r.id)} className="rowline py-3 flex justify-between items-center gap-3">
        <span><b>{nameOr(r.name, 'فرع بدون اسم')}</b><span className="text-muted"> · {text(r.address)} · <Bidi>{text(r.phone)}</Bidi></span></span>
        <AdminPress className="inline-block"><button className="btn btn-soft !px-3" onClick={() => void del(r.id)}>حذف</button></AdminPress></div>)}</div></ListsEnter>
    </States></div></AdminEnter>
}
/* ---------- Exports + 2FA + push status ---------- */
export function ExportsSecurity() {
  const { orgId } = useAuth()
  const twofa = useApi<Row>('/auth/2fa/status')
  const push = useApi<Row>(orgId ? `/smart/push/status${qs({ organization_id: orgId })}` : null)
  const [pw, setPw] = useState(''); const [code, setCode] = useState(''); const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  async function act(path: string, body?: unknown) {
    try { const r = await api<Row>(path, { method: 'POST', body }); setMsg({ text: JSON.stringify(r).slice(0, 200), ok: true }); await twofa.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }) } }
  return <ReportsEnter><div><PageHead title="تصدير وأمان" sub="بياناتك تطلع، وحسابك محمي" />
    <ReportsHighlight><HeroCard label="التحقق بخطوتين" value={text(twofa.data?.enabled ?? twofa.data?.status)}>
      <ReportsIdle className="inline-block"><div>إشعارات المتصفح: {text(push.data?.enabled)}</div></ReportsIdle></HeroCard></ReportsHighlight>
    <ReportsProgress><div className="flex flex-wrap gap-2 mb-5">
      <ReportsPress className="inline-block"><a className="btn btn-primary" href={`/api/v1/students/export${qs({ organization_id: orgId })}`}>تصدير الطلاب</a></ReportsPress>
      <ReportsPress className="inline-block"><a className="btn btn-soft" href={`/api/v1/org-export.xlsx${qs({ organization_id: orgId })}`}>تصدير المنظمة Excel</a></ReportsPress>
    </div></ReportsProgress>
    <SettingsEnter><form onSubmit={e => { e.preventDefault(); void act('/auth/2fa/enroll', { password: pw }) }} className="rounded-3xl soft-card p-5 mb-4">
      <SettingsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-3">تفعيل التحقق بخطوتين</h2></SettingsHighlight>
      <Field label="كلمة المرور"><input className="input" type="password" required value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <SettingsPress><button className="btn btn-primary w-full">بدء التفعيل</button></SettingsPress></form></SettingsEnter>
    <SettingsEnter><form onSubmit={e => { e.preventDefault(); void act('/auth/2fa/confirm', { code }) }} className="soft-card p-5">
      <Field label="كود التأكيد"><input className="input" inputMode="numeric" required value={code} onChange={e => setCode(e.target.value)} /></Field>
      <SettingsPress><button className="btn btn-soft w-full">تأكيد الكود</button></SettingsPress></form></SettingsEnter>
    {msg && <DismissibleNotice className="mt-4 soft-card p-4 font-bold flex items-center gap-3 break-words"
      onClose={() => setMsg(null)} Moment={msg.ok ? ReportsSuccess : ReportsError} ExitMoment={ReportsExit}>{msg.text}</DismissibleNotice>}<PushSubscribe/></div></ReportsEnter>
}
