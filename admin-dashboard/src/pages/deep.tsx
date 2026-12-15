import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { GRADE_OPTIONS, nameOr, num, text } from '../lib/format'
import { Check, Minus, Plus, X } from 'lucide-react'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, Bidi, StatusChip } from '../components/ui'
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
  const [msg, setMsg] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null)
  useEffect(() => () => { void scannerRef.current?.stop().catch(() => {}) }, [])
  async function submit(code: string) {
    if (!groupId) { setMsg('اختر المجموعة أولًا'); return }
    try {
      const r = await api<Row>(`/attendance/scan${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { group_id: groupId, qr_payload: code.trim() } })
      setMsg(r.already_recorded ? `مسجل من قبل: ${text(r.full_name)}` : `تم تسجيل حضور ${text(r.full_name)}`)
      setPayload('')
    } catch (e) { setMsg(err(e)) }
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
    } catch { setScanning(false); setMsg('الكاميرا غير متاحة — الصق كود الطالب يدويًا تحت') }
  }
  return <div><PageHead title="امسح وسجل الحضور" sub="QR الطالب أو الكود يدويًا" />
    <HeroCard label="حضور بالمسح" value="QR"><div>كل مسحة تسجل طالب واحد، والتكرار لا يضاعف السجل</div></HeroCard>
    <GroupSelect value={groupId} onChange={setGroupId} />
    <div id="qr-reader" className="rounded-3xl overflow-hidden soft-card min-h-40 mb-4" />
    {!scanning && <button className="btn btn-primary w-full mb-4" onClick={() => void startCamera()}>تشغيل الكاميرا</button>}
    <form onSubmit={e => { e.preventDefault(); void submit(payload) }}>
      <Field label="كود QR يدويًا"><input className="input" value={payload} onChange={e => setPayload(e.target.value)} required /></Field>
      <button className="btn btn-soft w-full">تسجيل الحضور</button></form>
    {msg && <div role="status" className="mt-4 font-bold">{msg}</div>}</div>
}

/* ---------- MCQ editor (create + replace questions) ---------- */
interface Q { question_text: string; options: string[]; correct_option: number }
const blankQ = (): Q => ({ question_text: '', options: ['', '', '', ''], correct_option: 0 })
export function McqEditor() {
  const { orgId } = useAuth()
  const [title, setTitle] = useState(''); const [marks, setMarks] = useState('30')
  const [groupId, setGroupId] = useState(''); const [qsList, setQsList] = useState<Q[]>([blankQ()])
  const [mode, setMode] = useState('mcq'); const [formsUrl, setFormsUrl] = useState(''); const [timeLimit, setTimeLimit] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const exams = useApi<Page<Row>>(orgId ? `/exams${qs({ organization_id: orgId, per_page: 50 })}` : null)
  const [editId, setEditId] = useState('')
  async function loadQuestions(id: string) {
    setEditId(id); if (!id) return
    try {
      const r = await api<{ questions: Q[] }>(`/exams/${id}/questions${qs({ organization_id: orgId })}`)
      setQsList(r.questions.length ? r.questions : [blankQ()]); setMsg('تم تحميل الأسئلة — عدّل واحفظ')
    } catch (e) { setMsg(err(e)) }
  }
  const valid = qsList.every(q => q.question_text.trim() && q.options.filter(o => o.trim()).length >= 2)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const questions = qsList.map(q => ({ ...q, options: q.options.map(o => o.trim()).filter(Boolean),
      correct_option: Math.min(q.correct_option, q.options.filter(o => o.trim()).length - 1) }))
    try {
      if (editId) {
        await api(`/exams/${editId}/questions${qs({ organization_id: orgId })}`, { method: 'PUT', body: { questions } })
        setMsg('تم حفظ الأسئلة')
      } else {
        await api(`/exams${qs({ organization_id: orgId })}`, { method: 'POST',
          body: { title, total_marks: Number(marks), group_id: groupId || null, mode,
            forms_url: mode === 'forms' ? formsUrl.trim() : null,
            time_limit_minutes: timeLimit ? Number(timeLimit) : null,
            questions: mode === 'mcq' ? questions : null } })
        setMsg('تم إنشاء الامتحان'); await exams.reload()
      }
    } catch (ex) { setMsg(err(ex)) }
  }
  return <div><PageHead title="حرر أسئلة الامتحان" sub="اختيار من متعدد وتصحيح تلقائي" />
    <HeroCard label="أسئلة" value={String(qsList.length)}><div>علّم الإجابة الصحيحة لكل سؤال</div></HeroCard>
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
      {qsList.map((q, i) => <fieldset key={i} className="soft-card p-4 mb-4">
        <legend className="font-extrabold px-2">سؤال {i + 1}</legend>
        <Field label="نص السؤال"><input className="input" required value={q.question_text}
          onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, question_text: e.target.value } : x))} /></Field>
        {q.options.map((o, k) => <div key={k} className="flex items-center gap-2 mb-2">
          <input type="radio" name={`correct-${i}`} aria-label={`الإجابة الصحيحة ${k + 1}`} checked={q.correct_option === k}
            onChange={() => setQsList(qsList.map((x, j) => j === i ? { ...x, correct_option: k } : x))} />
          <input className="input" placeholder={`اختيار ${k + 1}`} value={o}
            onChange={e => setQsList(qsList.map((x, j) => j === i ? { ...x, options: x.options.map((y, m) => m === k ? e.target.value : y) } : x))} />
        </div>)}
        {qsList.length > 1 && <button type="button" className="btn btn-soft" onClick={() => setQsList(qsList.filter((_, j) => j !== i))}>حذف السؤال</button>}
      </fieldset>)}
      <button type="button" className="btn btn-soft w-full mb-3" onClick={() => setQsList([...qsList, blankQ()])}><Plus size={18} strokeWidth={2.5} aria-hidden/>سؤال جديد</button>
      {msg && <div role="status" className="mb-3 font-bold">{msg}</div>}
      <button className="btn btn-primary w-full" disabled={mode === 'mcq' && !editId ? !valid : mode === 'forms' && !formsUrl.trim()}>{editId ? 'حفظ الأسئلة' : 'إنشاء الامتحان'}</button>
    </form></div>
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
  return <div><PageHead title="اطبع كشف المجموعة" sub="حضور ودرجات وكروت QR" />
    <div className="print:hidden"><GroupSelect value={groupId} onChange={setGroupId} /></div>
    <States loading={sheet.loading && !!groupId} error={sheet.error} empty={!groupId} reload={() => void sheet.reload()}>
      {d && <div>
        <HeroCard label={text(d.group.name)} value={String(d.students.length)}><div>طالب في الكشف</div></HeroCard>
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
            <td className="print:hidden"><button className="btn btn-soft !px-3" onClick={() => void showQr(s.student_id)}>QR</button></td>
          </tr>)}</tbody></table></div>
        {qr && <div className="rounded-3xl soft-card p-5 mt-4 text-center">
          <div className="font-extrabold mb-2">{nameOr(qr.full_name, 'طالب بدون اسم')} · <Bidi>{text(qr.code)}</Bidi></div>
          <div dangerouslySetInnerHTML={{ __html: String(qr.qr_svg ?? '') }} /></div>}
        {msg && <div role="alert" className="mt-3 font-bold">{msg}</div>}
        <button className="btn btn-primary w-full mt-4 print:hidden" onClick={() => window.print()}>طباعة الكشف</button>
      </div>}
    </States></div>
}

/* ---------- Bulk student import (file + paste contacts) ---------- */
export function BulkImport() {
  const { orgId } = useAuth()
  const [msg, setMsg] = useState<string | null>(null)
  const [paste, setPaste] = useState(''); const [grade, setGrade] = useState('prep1')
  async function upload(file: File) {
    const fd = new FormData(); fd.append('file', file)
    try {
      const r = await api<Row>(`/students/import${qs({ organization_id: orgId })}`, { method: 'POST', formData: fd })
      setMsg(`تم استيراد ${text(r.created)} طالب`)
    } catch (e) { setMsg(err(e)) }
  }
  async function importPaste() {
    const rows = paste.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const [full_name, phone, parent_phone] = l.split(/[,\t]/).map(s => s?.trim())
      return { full_name, phone: phone || undefined, parent_phone: parent_phone || undefined }
    })
    if (!rows.length) { setMsg('الصق أسماء الطلاب أولًا'); return }
    try {
      const preview = await api<Row>(`/students/contacts/preview${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { rows, default_grade_level: grade } })
      const r = await api<Row>(`/students/contacts/import${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { rows, default_grade_level: grade } })
      setMsg(`معاينة: ${JSON.stringify(preview).slice(0, 120)} — نتيجة الاستيراد: ${JSON.stringify(r).slice(0, 160)}`)
    } catch (e) { setMsg(err(e)) }
  }
  return <div><PageHead title="استورد طلابك مرة واحدة" sub="ملف CSV/Excel أو لصق أسماء" />
    <HeroCard label="استيراد جماعي" value="CSV"><div>الملف: الاسم، الصف، هاتف الطالب، هاتف ولي الأمر</div></HeroCard>
    <Field label="ملف الطلاب"><input className="input" type="file" accept=".csv,.xlsx,.xls"
      onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }} /></Field>
    <Field label="الصف الافتراضي للصق"><select className="input" value={grade} onChange={e => setGrade(e.target.value)}>
      {GRADE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></Field>
    <Field label="الصق: الاسم، هاتف الطالب، هاتف ولي الأمر (سطر لكل طالب)">
      <textarea className="input min-h-36" value={paste} onChange={e => setPaste(e.target.value)} /></Field>
    <button className="btn btn-primary w-full" onClick={() => void importPaste()}>معاينة واستيراد</button>
    {msg && <div role="status" className="mt-4 font-bold break-words">{msg}</div>}<PushSubscribe/></div>
}

/* ---------- WhatsApp settings (own number, addon, templates) ---------- */
export function WhatsAppSettings() {
  const { orgId } = useAuth()
  const cfg = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp` : null)
  const addon = useApi<Row>(orgId ? `/organizations/${orgId}/whatsapp/addon` : null)
  const [form, setForm] = useState({ phone_number_id: '', waba_id: '', display_number: '', access_token: '' })
  const [msg, setMsg] = useState<string | null>(null)
  async function act(path: string, body?: unknown) {
    try { await api(`/organizations/${orgId}/whatsapp${path}`, { method: 'POST', body }); setMsg('تم'); await cfg.reload(); await addon.reload() }
    catch (e) { setMsg(err(e)) }
  }
  const templates = Array.isArray(cfg.data?.templates) ? cfg.data.templates as Row[] : []
  return <div><PageHead title="واتساب من رقمك أنت" sub="الإرسال اليدوي مجاني، الأتمتة إضافة مدفوعة" />
    <HeroCard label="حالة الاتصال" value={text(cfg.data?.status)}>
      <div>الرقم: <Bidi>{text(cfg.data?.display_number)}</Bidi> · الإضافة: {text(addon.data?.status)}</div></HeroCard>
    <States loading={cfg.loading} error={cfg.error} reload={() => void cfg.reload()}>
      <form onSubmit={e => { e.preventDefault(); void act('/connect/manual', form) }} className="rounded-3xl soft-card p-5 mb-5">
        <h2 className="text-xl font-extrabold mb-3">ربط رقمك (Meta)</h2>
        <Field label="Phone Number ID"><input className="input" required value={form.phone_number_id} onChange={e => setForm({ ...form, phone_number_id: e.target.value })} /></Field>
        <Field label="WABA ID"><input className="input" value={form.waba_id} onChange={e => setForm({ ...form, waba_id: e.target.value })} /></Field>
        <Field label="الرقم الظاهر"><input className="input" inputMode="tel" value={form.display_number} onChange={e => setForm({ ...form, display_number: e.target.value })} /></Field>
        <Field label="Access Token (لا يظهر بعد الحفظ)"><input className="input" type="password" required value={form.access_token} onChange={e => setForm({ ...form, access_token: e.target.value })} /></Field>
        <button className="btn btn-primary w-full">ربط الرقم</button></form>
      <div className="flex flex-wrap gap-2 mb-5">
        <button className="btn btn-soft" onClick={() => void act('/test-status')}>اختبار الاتصال</button>
        <button className="btn btn-soft" onClick={() => void act('/addon/purchase')}>شراء/تجديد الأتمتة</button>
        <button className="btn btn-soft" onClick={() => void act('/disconnect')}>فصل الرقم</button>
      </div>
      <h2 className="text-xl font-extrabold mb-2">القوالب</h2>
      {templates.length === 0 ? <p className="text-muted">لا قوالب معروفة بعد — اختبر الاتصال أولًا</p> :
        templates.map((t, i) => <div key={i} className="rowline py-3 flex justify-between">
          <span className="font-bold">{nameOr(t.name, 'قالب')}</span><StatusChip value={t.status}/></div>)}
      {msg && <div role="status" className="mt-4 font-bold">{msg}</div>}
    </States></div>
}

/* ---------- Leaderboard / champion ---------- */
export function Leaderboard() {
  const { orgId } = useAuth()
  const [groupId, setGroupId] = useState('')
  const board = useApi<Row>(orgId ? `/leaderboard${qs({ organization_id: orgId, group_id: groupId || undefined, days: 7 })}` : null)
  const raw = (board.data?.entries ?? board.data?.items ?? board.data?.leaderboard ?? []) as Row[]
  const rows = Array.isArray(raw) ? raw : []
  const champ = rows[0]
  return <div><PageHead title="بطل الأسبوع" sub="أعلى الطلاب في آخر 7 أيام" />
    {champ && <ChampionEntrance name={nameOr(champ.full_name ?? champ.name, 'طالب بدون اسم')} title="بطل الأسبوع"
      pointsLabel={`${num(champ.points ?? champ.score)} نقطة`} />}
    <GroupSelect value={groupId} onChange={setGroupId} />
    <States loading={board.loading} error={board.error} empty={rows.length === 0} reload={() => void board.reload()}>
      <div className="grid gap-3">{rows.map((r, i) =>
        <div key={String(r.student_id ?? r.id ?? i)} className="row-card p-4 flex items-center gap-3">
          <span aria-hidden className={`h-11 w-11 rounded-full grid place-items-center font-black ${i === 0 ? 'bg-ink text-white' : 'bg-white text-ink'}`}>{i + 1}</span>
          <span className="font-extrabold flex-1 truncate">{nameOr(r.full_name ?? r.name, 'طالب بدون اسم')}</span>
          <span className="status status-light">{num(r.points ?? r.score)} نقطة</span></div>)}</div>
    </States></div>
}
/* ---------- Branches ---------- */
export function Branches() {
  const { orgId } = useAuth()
  const list = useApi<Page<Row>>(orgId ? `/organizations/${orgId}/branches?per_page=50` : null)
  const [form, setForm] = useState({ name: '', address: '', phone: '' })
  const [msg, setMsg] = useState<string | null>(null)
  async function add(e: React.FormEvent) { e.preventDefault()
    try { await api(`/organizations/${orgId}/branches`, { method: 'POST', body: form }); setMsg('تمت إضافة الفرع'); setForm({ name: '', address: '', phone: '' }); await list.reload() }
    catch (ex) { setMsg(err(ex)) } }
  async function del(id: unknown) {
    try { await api(`/organizations/${orgId}/branches/${String(id)}`, { method: 'DELETE' }); await list.reload() }
    catch (ex) { setMsg(err(ex)) } }
  const rows = list.data?.items ?? []
  return <div><PageHead title="فروعك كلها" sub="كل فرع بطلابه ومجموعاته" />
    <HeroCard label="الفروع" value={String(list.data?.total ?? rows.length)}><div>إضافة وحذف من هنا</div></HeroCard>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <Field label="اسم الفرع"><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="العنوان"><input className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></Field>
      <Field label="الهاتف"><input className="input" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
      {msg && <div role="status" className="mb-3 font-bold">{msg}</div>}
      <button className="btn btn-primary w-full">إضافة فرع</button></form>
    <States loading={list.loading} error={list.error} empty={rows.length === 0} reload={() => void list.reload()}>
      {rows.map(r => <div key={String(r.id)} className="rowline py-3 flex justify-between items-center gap-3">
        <span><b>{nameOr(r.name, 'فرع بدون اسم')}</b><span className="text-muted"> · {text(r.address)} · <Bidi>{text(r.phone)}</Bidi></span></span>
        <button className="btn btn-soft !px-3" onClick={() => void del(r.id)}>حذف</button></div>)}
    </States></div>
}
/* ---------- Exports + 2FA + push status ---------- */
export function ExportsSecurity() {
  const { orgId } = useAuth()
  const twofa = useApi<Row>('/auth/2fa/status')
  const push = useApi<Row>(orgId ? `/smart/push/status${qs({ organization_id: orgId })}` : null)
  const [pw, setPw] = useState(''); const [code, setCode] = useState(''); const [msg, setMsg] = useState<string | null>(null)
  async function act(path: string, body?: unknown) {
    try { const r = await api<Row>(path, { method: 'POST', body }); setMsg(JSON.stringify(r).slice(0, 200)); await twofa.reload() }
    catch (ex) { setMsg(err(ex)) } }
  return <div><PageHead title="تصدير وأمان" sub="بياناتك تطلع، وحسابك محمي" />
    <HeroCard label="التحقق بخطوتين" value={text(twofa.data?.enabled ?? twofa.data?.status)}>
      <div>إشعارات المتصفح: {text(push.data?.enabled)}</div></HeroCard>
    <div className="flex flex-wrap gap-2 mb-5">
      <a className="btn btn-primary" href={`/api/v1/students/export${qs({ organization_id: orgId })}`}>تصدير الطلاب</a>
      <a className="btn btn-soft" href={`/api/v1/org-export.xlsx${qs({ organization_id: orgId })}`}>تصدير المنظمة Excel</a>
    </div>
    <form onSubmit={e => { e.preventDefault(); void act('/auth/2fa/enroll', { password: pw }) }} className="rounded-3xl soft-card p-5 mb-4">
      <h2 className="text-xl font-extrabold mb-3">تفعيل التحقق بخطوتين</h2>
      <Field label="كلمة المرور"><input className="input" type="password" required value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <button className="btn btn-primary w-full">بدء التفعيل</button></form>
    <form onSubmit={e => { e.preventDefault(); void act('/auth/2fa/confirm', { code }) }} className="soft-card p-5">
      <Field label="كود التأكيد"><input className="input" inputMode="numeric" required value={code} onChange={e => setCode(e.target.value)} /></Field>
      <button className="btn btn-soft w-full">تأكيد الكود</button></form>
    {msg && <div role="status" className="mt-4 font-bold break-words">{msg}</div>}<PushSubscribe/></div>
}
