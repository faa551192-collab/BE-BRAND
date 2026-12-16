import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { enumLabel, nameOr, num, text } from '../lib/format'
import type { Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, DismissibleNotice } from '../components/ui'
// Motion wiring: identity / payment / notifications / exams domains,
// Upload on logo+signature fields, Success on a submitted exam.
// Msg notices: Success/Error in, Exit on dismiss.
import { IdentityEnter } from '../motion/domains/identity/IdentityEnter'
import { IdentityPress } from '../motion/domains/identity/IdentityPress'
import { IdentityHighlight } from '../motion/domains/identity/IdentityHighlight'
import { IdentitySuccess } from '../motion/domains/identity/IdentitySuccess'
import { IdentityError } from '../motion/domains/identity/IdentityError'
import { IdentityLoading } from '../motion/domains/identity/IdentityLoading'
import { IdentityExit } from '../motion/domains/identity/IdentityExit'
import { IdentityIdle } from '../motion/domains/identity/IdentityIdle'
import { IdentityProgress } from '../motion/domains/identity/IdentityProgress'
import { PaymentEnter } from '../motion/domains/payment/PaymentEnter'
import { PaymentPress } from '../motion/domains/payment/PaymentPress'
import { PaymentHighlight } from '../motion/domains/payment/PaymentHighlight'
import { PaymentSuccess } from '../motion/domains/payment/PaymentSuccess'
import { PaymentError } from '../motion/domains/payment/PaymentError'
import { PaymentLoading } from '../motion/domains/payment/PaymentLoading'
import { PaymentEmpty } from '../motion/domains/payment/PaymentEmpty'
import { PaymentExit } from '../motion/domains/payment/PaymentExit'
import { PaymentIdle } from '../motion/domains/payment/PaymentIdle'
import { PaymentProgress } from '../motion/domains/payment/PaymentProgress'
import { NotificationsEnter } from '../motion/domains/notifications/NotificationsEnter'
import { NotificationsPress } from '../motion/domains/notifications/NotificationsPress'
import { NotificationsHighlight } from '../motion/domains/notifications/NotificationsHighlight'
import { NotificationsSuccess } from '../motion/domains/notifications/NotificationsSuccess'
import { NotificationsError } from '../motion/domains/notifications/NotificationsError'
import { NotificationsLoading } from '../motion/domains/notifications/NotificationsLoading'
import { NotificationsEmpty } from '../motion/domains/notifications/NotificationsEmpty'
import { NotificationsExit } from '../motion/domains/notifications/NotificationsExit'
import { NotificationsIdle } from '../motion/domains/notifications/NotificationsIdle'
import { NotificationsProgress } from '../motion/domains/notifications/NotificationsProgress'
import { ExamsEnter } from '../motion/domains/exams/ExamsEnter'
import { ExamsPress } from '../motion/domains/exams/ExamsPress'
import { ExamsHighlight } from '../motion/domains/exams/ExamsHighlight'
import { ExamsSuccess } from '../motion/domains/exams/ExamsSuccess'
import { ExamsError } from '../motion/domains/exams/ExamsError'
import { ExamsLoading } from '../motion/domains/exams/ExamsLoading'
import { ExamsEmpty } from '../motion/domains/exams/ExamsEmpty'
import { ExamsExit } from '../motion/domains/exams/ExamsExit'
import { ExamsIdle } from '../motion/domains/exams/ExamsIdle'
import { ExamsProgress } from '../motion/domains/exams/ExamsProgress'
import { UploadPress } from '../motion/domains/upload/UploadPress'
import { SuccessSuccess } from '../motion/domains/success/SuccessSuccess'
import { FormsHighlight } from '../motion/domains/forms/FormsHighlight'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { Box } from '../motion/highlighters/Box'
import { playSound } from '../lib/sounds'

const err = (e: unknown) => e instanceof Error ? e.message : 'حدث خطأ'
const str = (v: unknown) => typeof v === 'string' ? v : ''

/* ---------- Identity / white-label editor ---------- */
const LINK_KEYS = ['whatsapp','facebook','youtube','telegram','phone','location'] as const
const LINK_LABELS: Record<string, string> = {
  whatsapp: 'رابط واتساب', facebook: 'رابط فيسبوك', youtube: 'رابط يوتيوب',
  telegram: 'رابط تيليجرام', phone: 'رقم الهاتف', location: 'رابط الموقع',
}
export function IdentityEditor() {
  const { orgId } = useAuth()
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const [f, setF] = useState<Record<string,string>>({})
  const [links, setLinks] = useState<Record<string,string>>({})
  const [landing, setLanding] = useState(true)
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const loadedOrg = useRef<string|null>(null)
  useEffect(() => { if (org.data && loadedOrg.current !== orgId) { loadedOrg.current = orgId
    setF({ logo_url: str(org.data.logo_url), primary_color: str(org.data.primary_color) || '#1d6ff2',
      accent_color: str(org.data.accent_color) || '#5b9bf8', welcome_line: str(org.data.welcome_line),
      signature_url: str(org.data.signature_url), signature_name: str(org.data.signature_name),
      login_theme: str(org.data.login_theme) || 'branded', theme_preset: str(org.data.theme_preset) || 'mono',
      custom_domain: str(org.data.custom_domain) })
    const pl = (org.data.public_links ?? {}) as Record<string,unknown>
    setLinks(Object.fromEntries(LINK_KEYS.map(k => [k, str(pl[k])])))
    setLanding(org.data.landing_public !== false)
  } }, [org.data, orgId])
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement|HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value })
  async function save(e: React.FormEvent) { e.preventDefault()
    const orig = org.data ?? {}
    const body: Record<string,unknown> = {}
    if (landing !== (orig.landing_public !== false)) body.landing_public = landing
    const newLinks = Object.fromEntries(Object.entries(links).filter(([,v]) => v.trim()))
    if (JSON.stringify(newLinks) !== JSON.stringify(orig.public_links ?? {})) body.public_links = newLinks
    for (const [k,v] of Object.entries(f)) {
      const next = v.trim() || null
      if (next !== (str(orig[k]) || null)) body[k] = next }
    if (Object.keys(body).length === 0) { setMsg({ text: 'مفيش تغييرات للحفظ', ok: false }); return }
    try { await api(`/organizations/${orgId}/identity`, { method:'PATCH', body })
      setMsg({ text: 'تم حفظ الهوية', ok: true }); playSound('success', true); await org.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }); playSound('error', true) } }
  async function upload(kind: 'logo'|'signature', file: File) {
    const fd = new FormData(); fd.append('file', file)
    try { await api(`/organizations/${orgId}/${kind}`, { method:'POST', formData: fd })
      setMsg({ text: kind === 'logo' ? 'تم رفع الشعار' : 'تم رفع التوقيع', ok: true }); await org.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }) } }
  return <IdentityEnter><div><PageHead title="هوية منظمتك" sub={text(org.data?.name)}/>
    <IdentityHighlight><HeroCard label="رابط صفحتك العامة" value={`/o/${String(org.data?.slug ?? '—')}`}>
      <div className="flex items-center gap-3">
        <IdentityIdle className="inline-block"><span className="h-10 w-10 rounded-full grid place-items-center font-black text-white"
          style={{ background: f.primary_color || '#1d6ff2' }}>{text(org.data?.name).charAt(0) || 'B'}</span></IdentityIdle>
        <Box className="inline-block"><span>{f.welcome_line || 'سطر الترحيب يظهر هنا'}</span></Box>
        <span className="h-2.5 w-16 rounded-full" style={{ background: f.accent_color || '#5b9bf8' }}/>
      </div></HeroCard></IdentityHighlight>
    <States loading={org.loading} error={org.error} reload={() => void org.reload()}
      moments={{ loading: IdentityLoading, error: IdentityError }}>
    <form onSubmit={save}>
      <Field label="رابط الشعار"><input className="input" value={f.logo_url ?? ''} onChange={set('logo_url')} placeholder="https://…"/></Field>
      <UploadPress><Field label="أو ارفع الشعار من الموبايل"><input className="input" type="file" accept="image/*"
        onChange={e => { const x = e.target.files?.[0]; if (x) void upload('logo', x) }}/></Field></UploadPress>
      <IdentityProgress><div className="grid grid-cols-2 gap-3">
        <Field label="اللون الأساسي"><input className="input" type="color" value={f.primary_color || '#1d6ff2'} onChange={set('primary_color')}/></Field>
        <Field label="لون التمييز"><input className="input" type="color" value={f.accent_color || '#5b9bf8'} onChange={set('accent_color')}/></Field>
      </div></IdentityProgress>
      <FormsHighlight><Field label="سطر الترحيب"><input className="input" value={f.welcome_line ?? ''} onChange={set('welcome_line')}/></Field></FormsHighlight>
      <Field label="اسم المدرس (التوقيع)"><input className="input" value={f.signature_name ?? ''} onChange={set('signature_name')}/></Field>
      <Field label="رابط صورة التوقيع"><input className="input" value={f.signature_url ?? ''} onChange={set('signature_url')}/></Field>
      <UploadPress><Field label="أو ارفع التوقيع"><input className="input" type="file" accept="image/*"
        onChange={e => { const x = e.target.files?.[0]; if (x) void upload('signature', x) }}/></Field></UploadPress>
      <Field label="شكل صفحة الدخول"><select className="input" value={f.login_theme ?? 'branded'} onChange={set('login_theme')}>
        <option value="branded">هويتي</option><option value="lamp">المصباح</option><option value="cinematic">سينمائي (Be Brand)</option></select></Field>
      <Field label="ثيم جاهز"><select className="input" value={f.theme_preset ?? 'custom'} onChange={set('theme_preset')}>
        {[...new Set(['blue','mono','custom','be-brand','heritage', f.theme_preset].filter(Boolean))].map(t =>
          <option key={t} value={t}>{enumLabel(t) || 'مخصص'}</option>)}</select></Field>
      <Field label="دومين خاص (بلاتينيوم)"><input className="input" value={f.custom_domain ?? ''} onChange={set('custom_domain')} placeholder="center.example.com"/></Field>
      {LINK_KEYS.map(k => <Field key={k} label={LINK_LABELS[k]}><input className="input" value={links[k] ?? ''}
        onChange={e => setLinks({ ...links, [k]: e.target.value })}/></Field>)}
      <label className="flex items-center gap-3 font-bold mb-4 min-h-12">
        <input type="checkbox" className="h-6 w-6" checked={landing} onChange={e => setLanding(e.target.checked)}/>
        الصفحة العامة ظاهرة للجميع</label>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? IdentitySuccess : IdentityError} ExitMoment={IdentityExit}>{msg.text}</DismissibleNotice>}
      <IdentityPress><button className="btn btn-primary w-full">حفظ الهوية</button></IdentityPress>
    </form></States></div></IdentityEnter>
}

/* ---------- Payment methods (Vodafone Cash + InstaPay only) ---------- */
export function PaymentMethods() {
  const { orgId } = useAuth()
  const cfg = useApi<Row>(orgId ? `/organizations/${orgId}/payment-methods` : null)
  const [f, setF] = useState({ vodafone_cash_number:'', instapay_handle:'', instapay_link:'' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const loadedCfg = useRef<string|null>(null)
  useEffect(() => { if (cfg.data && loadedCfg.current !== orgId) { loadedCfg.current = orgId; setF({ vodafone_cash_number: str(cfg.data.vodafone_cash_number),
    instapay_handle: str(cfg.data.instapay_handle), instapay_link: str(cfg.data.instapay_link) }) } }, [cfg.data, orgId])
  async function save(e: React.FormEvent) { e.preventDefault()
    try { await api(`/organizations/${orgId}/payment-methods`, { method:'PATCH',
      body: { vodafone_cash_number: f.vodafone_cash_number.trim() || null,
        instapay_handle: f.instapay_handle.trim() || null,
        instapay_link: f.instapay_link.trim() || null } })
      setMsg({ text: 'تم حفظ طرق الدفع', ok: true }); playSound('success', true); await cfg.reload() }
    catch (ex) { setMsg({ text: err(ex), ok: false }); playSound('error', true) } }
  return <PaymentEnter><div><PageHead title="طرق دفع طلابك" sub="فودافون كاش وInstaPay بس — على رقمك أنت"/>
    <PaymentHighlight><HeroCard label="فودافون كاش" value={cfg.data?.vodafone_cash_configured ? 'مفعّل' : 'غير مفعّل'}>
      <PaymentIdle className="inline-block"><div>InstaPay: {cfg.data?.instapay_configured ? 'مفعّل' : 'غير مفعّل'} · اترك الحقل فاضيًا لإلغاء الطريقة</div></PaymentIdle>
      {cfg.data && !cfg.data.vodafone_cash_configured && !cfg.data.instapay_configured &&
        <PaymentEmpty><p className="font-bold mt-2">لسه ما فعّلت أي طريقة دفع</p></PaymentEmpty>}
    </HeroCard></PaymentHighlight>
    <States loading={cfg.loading} error={cfg.error} reload={() => void cfg.reload()}
      moments={{ loading: PaymentLoading, error: PaymentError }}>
    <form onSubmit={save}><PaymentProgress><div>
      <Field label="رقم فودافون كاش"><input className="input" inputMode="tel" value={f.vodafone_cash_number}
        onChange={e => setF({ ...f, vodafone_cash_number: e.target.value })} placeholder="01xxxxxxxxx"/></Field>
      <Field label="InstaPay handle"><input className="input" value={f.instapay_handle}
        onChange={e => setF({ ...f, instapay_handle: e.target.value })} placeholder="name@instapay"/></Field>
      <Field label="رابط InstaPay"><input className="input" value={f.instapay_link}
        onChange={e => setF({ ...f, instapay_link: e.target.value })} placeholder="https://…"/></Field>
      </div></PaymentProgress>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? PaymentSuccess : PaymentError} ExitMoment={PaymentExit}>{msg.text}</DismissibleNotice>}
      <PaymentPress><button className="btn btn-primary w-full">حفظ طرق الدفع</button></PaymentPress>
    </form></States></div></PaymentEnter>
}

/* ---------- Web push: subscribe ONLY if server VAPID enabled ---------- */
function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - b64.length % 4) % 4)
  const raw = atob((b64 + pad).replace(/-/g,'+').replace(/_/g,'/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}
export function PushSubscribe() {
  const { orgId } = useAuth()
  const st = useApi<Row>(orgId ? `/smart/push/status${qs({ organization_id: orgId })}` : null)
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const enabled = st.data?.enabled === true && typeof st.data?.public_key === 'string'
  async function subscribe() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window))
        throw new Error('المتصفح ده لا يدعم إشعارات الويب')
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') throw new Error('الإذن مرفوض — فعّل الإشعارات من إعدادات المتصفح')
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true,
        applicationServerKey: b64ToBytes(String(st.data?.public_key)) as BufferSource })
      const j = sub.toJSON()
      await api(`/smart/push/subscribe${qs({ organization_id: orgId })}`, { method:'POST',
        body: { endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth } })
      setMsg({ text: 'تم تفعيل إشعارات المتصفح', ok: true }); playSound('success', true)
    } catch (ex) { setMsg({ text: err(ex), ok: false }); playSound('error', true) } }
  async function unsubscribe() {
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) { await api(`/smart/push/subscribe${qs({ organization_id: orgId, endpoint: sub.endpoint })}`,
        { method:'DELETE' }); await sub.unsubscribe() }
      setMsg({ text: 'تم إيقاف إشعارات المتصفح', ok: true })
    } catch (ex) { setMsg({ text: err(ex), ok: false }) } }
  return <NotificationsEnter><section className="rounded-3xl soft-card p-5 mt-5">
    <NotificationsHighlight className="inline-block"><h2 className="text-xl font-extrabold mb-2">إشعارات المتصفح</h2></NotificationsHighlight>
    {st.loading ? <NotificationsLoading><p>جاري التحقق…</p></NotificationsLoading>
    : enabled ? <><NotificationsIdle><p className="mb-3">الخادم جاهز للإشعارات (VAPID مفعّل).</p></NotificationsIdle>
      <NotificationsProgress><div className="flex gap-2">
        <NotificationsPress className="inline-block"><button className="btn btn-primary" onClick={() => void subscribe()}>تفعيل الإشعارات</button></NotificationsPress>
        <NotificationsPress className="inline-block"><button className="btn btn-soft" onClick={() => void unsubscribe()}>إيقاف</button></NotificationsPress>
      </div></NotificationsProgress></>
    : <NotificationsEmpty><p>غير مفعّلة على الخادم بعد — مفاتيح VAPID لسه ما اتضبطتش على Railway، فمش هنوعدك بإشعار مش هيوصل.</p></NotificationsEmpty>}
    {msg && <DismissibleNotice className="mt-3 soft-card p-4 font-bold flex items-center gap-3"
      onClose={() => setMsg(null)} Moment={msg.ok ? NotificationsSuccess : NotificationsError}
      ExitMoment={NotificationsExit}>{msg.text}</DismissibleNotice>}
  </section></NotificationsEnter>
}

/* ---------- Exam take: timer + Google Forms + MCQ submit ---------- */
interface TakeQ { id: string; question_text: string; options: string[] }
export function ExamTake() {
  const { examId } = useParams(); const { orgId } = useAuth()
  const exam = useApi<Row>(examId && orgId ? `/exams/${examId}${qs({ organization_id: orgId })}` : null)
  const isMcq = exam.data?.mode === 'mcq'
  const take = useApi<Row>(examId && orgId && isMcq ? `/exams/${examId}/take${qs({ organization_id: orgId })}` : null)
  const [answers, setAnswers] = useState<Record<string,number>>({})
  const [left, setLeft] = useState<number|null>(null)
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const submitted = useRef(false)
  const questions = (take.data?.questions ?? []) as TakeQ[]
  const deadline = str(take.data?.deadline_at)
  async function submit(auto = false) {
    if (submitted.current) return; submitted.current = true
    try {
      const r = await api<Row>(`/exams/${examId}/submit${qs({ organization_id: orgId })}`,
        { method:'POST', body: { answers: questions.map(q => ({ question_id: q.id,
          selected_option: answers[q.id] ?? -1 })) } })
      setMsg({ text: `${auto ? 'انتهى الوقت واتسلّم تلقائيًا — ' : ''}درجتك ${num(r.marks)} من ${num(r.total_marks)}`, ok: true })
      playSound('success', true); await take.reload()
    } catch (ex) { submitted.current = false; setMsg({ text: err(ex), ok: false }); playSound('error', true) } }
  useEffect(() => { if (!deadline) return
    const tick = () => { const s = Math.max(0, Math.floor((Date.parse(deadline) - Date.now()) / 1000))
      setLeft(s); if (s === 0 && !take.data?.submitted) void submit(true) }
    tick(); const id = setInterval(tick, 1000); return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline])
  const mm = left === null ? null : `${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}`
  const formsUrl = str(exam.data?.forms_url)
  const answered = Object.keys(answers).length
  return <ExamsEnter><div><PageHead title={nameOr(take.data?.title ?? exam.data?.title, 'الامتحان')}
      sub={take.data?.time_limit_minutes ? `المدة ${num(take.data.time_limit_minutes)} دقيقة` : 'من غير مؤقّت'}/>
    <ExamsHighlight><HeroCard label="الوقت المتبقي" value={mm ?? '—'}>
      {take.data?.submitted
        ? <SuccessSuccess className="inline-block"><div>اتسلّم — درجتك {num(take.data.marks)} من {num(take.data.total_marks)}</div></SuccessSuccess>
        : <div>{questions.length} سؤال · الدرجة من {num(take.data?.total_marks)} · جاوبت {answered}</div>}
      {questions.length > 0 && !take.data?.submitted &&
        <ExamsProgress><div aria-hidden className="mt-3 h-2 rounded-full bg-white/25 overflow-hidden">
          <div className="h-full w-full rounded-full bg-white origin-right ltr:origin-left transition-transform duration-300"
            style={{ transform: `scaleX(${answered / questions.length})` }}/>
        </div></ExamsProgress>}
    </HeroCard></ExamsHighlight>
    {formsUrl && <ExamsIdle className="mb-5"><ExamsPress><a className="btn btn-primary w-full" href={formsUrl} target="_blank" rel="noreferrer">
      افتح امتحان Google Forms</a></ExamsPress></ExamsIdle>}
    <States loading={exam.loading || (isMcq && take.loading)} error={exam.error ?? take.error} empty={!formsUrl && questions.length === 0}
      reload={() => void take.reload()}
      moments={{ loading: ExamsLoading, error: ExamsError, empty: ExamsEmpty }}>
      <ListsEnter><div>
      {questions.map((q, i) => <fieldset key={q.id} className="soft-card p-4 mb-4">
        <legend className="font-extrabold px-2">سؤال {i+1}</legend>
        <p className="font-bold mb-3">{q.question_text}</p>
        {q.options.map((o, k) => <label key={k}
          className={`flex items-center gap-3 rounded-2xl border p-3 mb-2 min-h-12 font-bold cursor-pointer ${answers[q.id]===k ? 'bg-ink text-white border-ink' : 'border-line'}`}>
          <input type="radio" name={q.id} checked={answers[q.id]===k} disabled={!!take.data?.submitted}
            onChange={() => setAnswers({ ...answers, [q.id]: k })}/>{o}</label>)}
      </fieldset>)}
      </div></ListsEnter>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? ExamsSuccess : ExamsError} ExitMoment={ExamsExit}>{msg.text}</DismissibleNotice>}
      {take.data?.attempt_status === 'expired' && <p className="font-bold mb-3">انتهى وقت هذا الامتحان، ولا يمكن تسليم إجابات جديدة.</p>}
      {questions.length > 0 && !take.data?.submitted && take.data?.attempt_status !== 'expired' &&
        <ExamsPress><button className="btn btn-primary w-full" onClick={() => void submit()}>تسليم الامتحان</button></ExamsPress>}
    </States></div></ExamsEnter>
}
