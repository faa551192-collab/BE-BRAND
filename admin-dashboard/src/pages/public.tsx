import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { countLabel, gradeLabel, groupsAr, nameOr, text } from '../lib/format'
import type { Row } from '../lib/types'
import { PageHead, HeroCard, Money, States, EmptyState, Field, DismissibleNotice, PasswordInput } from '../components/ui'
import { Shake, Spinner } from '../components/micro'
// Motion wiring (initial bundle: single moments only): auth shell /
// login / apply / invite / reset, identity on the public org page,
// lessons on Watch, errors on NotFound, whatsapp on the booking CTA.
import { AuthEnter } from '../motion/domains/auth/AuthEnter'
import { AuthPress } from '../motion/domains/auth/AuthPress'
import { AuthHighlight } from '../motion/domains/auth/AuthHighlight'
import { AuthSuccess } from '../motion/domains/auth/AuthSuccess'
import { AuthError } from '../motion/domains/auth/AuthError'
import { AuthLoading } from '../motion/domains/auth/AuthLoading'
import { AuthExit } from '../motion/domains/auth/AuthExit'
import { AuthIdle } from '../motion/domains/auth/AuthIdle'
import { AuthProgress } from '../motion/domains/auth/AuthProgress'
import { IdentityEnter } from '../motion/domains/identity/IdentityEnter'
import { IdentityHighlight } from '../motion/domains/identity/IdentityHighlight'
import { IdentityLoading } from '../motion/domains/identity/IdentityLoading'
import { IdentityEmpty } from '../motion/domains/identity/IdentityEmpty'
import { IdentityError } from '../motion/domains/identity/IdentityError'
import { IdentityIdle } from '../motion/domains/identity/IdentityIdle'
import { LessonsEnter } from '../motion/domains/lessons/LessonsEnter'
import { LessonsHighlight } from '../motion/domains/lessons/LessonsHighlight'
import { LessonsLoading } from '../motion/domains/lessons/LessonsLoading'
import { LessonsError } from '../motion/domains/lessons/LessonsError'
import { LessonsProgress } from '../motion/domains/lessons/LessonsProgress'
import { ErrorsEnter } from '../motion/domains/errors/ErrorsEnter'
import { ErrorsPress } from '../motion/domains/errors/ErrorsPress'
import { ErrorsEmpty } from '../motion/domains/errors/ErrorsEmpty'
import { WhatsAppPress } from '../motion/domains/whatsapp/WhatsAppPress'
import { GroupsPress } from '../motion/domains/groups/GroupsPress'
import { FormsHighlight } from '../motion/domains/forms/FormsHighlight'
function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  const { t, lang, toggle } = useLang()
  return <main className="min-h-dvh bg-white px-4 py-10"><AuthEnter className="max-w-md mx-auto"><div>
    <div className="flex justify-end mb-3"><button type="button" onClick={toggle}
      className="chip !min-h-12 font-bold" aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}>
      {lang === 'ar' ? 'English' : 'العربية'}</button></div>
    <div className="hero-card hero-compact p-4 mb-5 flex items-center gap-4">
      <AuthIdle className="inline-block"><span aria-hidden className="h-14 w-14 rounded-full bg-white text-ink grid place-items-center text-2xl font-black">B</span></AuthIdle>
      <AuthHighlight><div><div className="font-extrabold text-xl">BE•BRAND</div>
      <div className="text-white/60 font-semibold text-sm">{t('tagline')}</div></div></AuthHighlight>
    </div>
    <PageHead title={title}/>{children}</div></AuthEnter></main>
}
export function Login() {
  const { login } = useAuth(); const nav = useNavigate(); const { t, tx } = useLang()
  const [id, setId] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState<string|null>(null); const [busy, setBusy] = useState(false); const [totp, setTotp] = useState<string|null>(null); const [code, setCode] = useState('')
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); setErr(null)
    try {
      if (totp) { await api('/auth/login/totp', { method:'POST', body:{ challenge_token: totp, code } }); location.href = '/'; return }
      const challenge = await login(id, pw)
      if (challenge) setTotp(challenge); else nav('/')
    } catch (x) { setErr(x instanceof Error ? x.message : 'error') } finally { setBusy(false) } }
  return <AuthShell title={t('welcomeBack')}><form onSubmit={submit}>
    {!totp ? <><FormsHighlight><Field label={t('phoneOrEmail')}><input dir="ltr" className="input" required autoComplete="username" value={id} onChange={e=>setId(e.target.value)}/></Field></FormsHighlight>
    <Field label={t('password')}><PasswordInput required autoComplete="current-password" value={pw} onChange={e=>setPw(e.target.value)}/></Field></>
    : <AuthProgress><p className="font-semibold mb-4">{tx('أدخل رمز التحقق من تطبيق المصادقة، أو أحد أكواد الاسترداد.')}</p>
      <Field label={t('verifyCode')}><input dir="ltr" className="input" required autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></Field></AuthProgress>}
    {err && <Shake signal={err}><DismissibleNotice onClose={() => setErr(null)} Moment={AuthError} ExitMoment={AuthExit}>{err}</DismissibleNotice></Shake>}
    {busy
      ? <AuthLoading><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{t('signingIn')}</button></AuthLoading>
      : <AuthPress><button className="btn btn-primary w-full">{t('login')}</button></AuthPress>}
    <div className="flex justify-between mt-2 font-bold"><Link className="inline-flex items-center min-h-12" to="/reset">{t('forgotPassword')}</Link><Link className="inline-flex items-center min-h-12" to="/apply">{t('teacherFreeMonth')}</Link></div>
  </form></AuthShell>
}
export function PublicOrg() {
  const { tx, lang } = useLang()
  const { slug } = useParams()
  const { data, error, errorObj, loading, reload } = useApi<Row>(slug ? `/public/orgs/${slug}` : null)
  const groups = (data?.groups as Row[] | undefined) ?? []
  return <main className="min-h-dvh bg-white px-4 py-8"><IdentityEnter className="max-w-2xl mx-auto"><div>
    <States loading={loading} error={errorObj ?? error} reload={() => void reload()}
      moments={{ loading: IdentityLoading, error: IdentityError }}>
      <PageHead title={nameOr(data?.name, tx('المركز التعليمي'))} sub={text(data?.welcome_line ?? data?.address) || undefined}/>
      <IdentityHighlight><HeroCard label={tx('المجموعات المتاحة')} value={countLabel(groups.length, groupsAr, ['No groups', '1 group', 'groups'], lang)}>
        {data?.phone ? <IdentityIdle className="inline-block"><div><bdi dir="ltr">{text(data.phone)}</bdi></div></IdentityIdle> : null}</HeroCard></IdentityHighlight>
      {groups.length === 0
        ? <IdentityEmpty><EmptyState title="لا مجموعات مفتوحة للحجز حاليًا" body="لم يفتح المركز مجموعات جديدة بعد. تواصل معه عبر واتساب لمعرفة أقرب موعد متاح."/></IdentityEmpty>
        : <div className="grid gap-3">{groups.map((g,i) =>
          <GroupsPress key={i}><div className="row-card p-4 flex items-center justify-between gap-3">
            <span><b>{nameOr(g.name, tx('مجموعة بدون اسم'))}</b>
              {gradeLabel(g.grade_level, lang) && <span className="text-muted font-semibold block text-sm">{gradeLabel(g.grade_level, lang)}</span>}</span>
            <span className="status status-info"><Money piasters={g.monthly_fee_piasters}/></span></div></GroupsPress>)}</div>}
      <WhatsAppPress className="mt-6"><a className="btn btn-primary w-full" href={data?.phone ? `https://wa.me/2${String(data.phone).replace(/\D/g,'')}` : '#'}>{tx('الحجز عبر واتساب')}</a></WhatsAppPress>
      <AuthPress className="mt-3"><Link className="btn btn-soft w-full" to="/login">{tx('تسجيل الدخول')}</Link></AuthPress>
      <p className="text-center text-faint mt-6">Powered by Be Brand</p>
    </States></div></IdentityEnter></main>
}
export function TrialApply() {
  const { t, tx } = useLang()
  const [f, setF] = useState({ full_name:'', phone:'', organization_name:'' }); const [msg,setMsg]=useState<{ text: string; ok: boolean }|null>(null)
  async function submit(e: React.FormEvent) { e.preventDefault()
    try { await api('/trial-applications', { method:'POST', body:f }); setMsg({ text: 'تم استلام طلبك، وسنراجعه ونتواصل معك', ok: true }) }
    catch (x) { setMsg({ text: x instanceof Error ? x.message : 'error', ok: false }) } }
  return <AuthShell title={t('freeMonth')}><form onSubmit={submit}>
    <FormsHighlight><Field label={tx('الاسم')}><input className="input" required dir="auto" value={f.full_name} onChange={e=>setF({...f,full_name:e.target.value})}/></Field></FormsHighlight>
    <Field label={tx('رقم الهاتف')}><input className="input" required dir="ltr" inputMode="tel" value={f.phone} onChange={e=>setF({...f,phone:e.target.value})}/></Field>
    <Field label={tx('اسم المركز')}><input className="input" dir="auto" value={f.organization_name} onChange={e=>setF({...f,organization_name:e.target.value})}/></Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{tx(msg.text)}</DismissibleNotice>}
    <AuthPress><button className="btn btn-primary w-full">{tx('تقديم الطلب')}</button></AuthPress></form></AuthShell>
}
const INVITE_ERRORS: Record<string, string> = {
  invite_not_found: 'رابط الدعوة غير صحيح. تأكد من نسخ الرابط كاملًا أو اطلب رابطًا جديدًا من المركز.',
  invite_expired: 'انتهت صلاحية رابط الدعوة. اطلب رابطًا جديدًا من المركز.',
  invite_used: 'استُخدم رابط الدعوة من قبل ولا يمكن استخدامه مرة أخرى. إن كنت قد سجلت بالفعل فتابع مع المركز.',
  invite_revoked: 'ألغى المركز رابط الدعوة هذا. اطلب رابطًا جديدًا من المركز.',
}
export function Invite() {
  const { t, tx, lang } = useLang()
  const { token } = useParams()
  const { data, error, errorCode, loading, reload } = useApi<Row>(token ? `/invites/${token}` : null)
  const [f, setF] = useState({ full_name: '', phone: '', guardian_name: '', guardian_phone: '', relationship: '' })
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [done, setDone] = useState(false)
  const consent = (data?.consent ?? null) as Row | null
  const consentText = consent ? text(lang === 'en' ? consent.text_en : consent.text_ar) : ''
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMsg(null)
    try {
      await api(`/invites/${token}/redeem`, { method: 'POST', body: {
        full_name: f.full_name, phone: f.phone || null,
        guardian_name: f.guardian_name, guardian_phone: f.guardian_phone,
        relationship: f.relationship || null,
        consent_version: text(consent?.version), consent_accepted: accepted,
        whatsapp_opt_in: false } })
      setDone(true)
    } catch (x) {
      const code = (x as { code?: string })?.code
      setMsg({ text: (code && INVITE_ERRORS[code]) || (x instanceof Error ? x.message : 'error'), ok: false })
    } finally { setBusy(false) } }
  if (done) return <AuthShell title={t('inviteTitle')}>
    <AuthSuccess><p className="font-bold mb-4">{tx('تم التسجيل بنجاح وانضممت إلى المجموعة. سيتواصل معك المركز ببيانات الدخول.')}</p></AuthSuccess>
    <AuthPress><Link className="btn btn-primary w-full" to="/login">{tx('تسجيل الدخول')}</Link></AuthPress></AuthShell>
  return <AuthShell title={t('inviteTitle')}>
    {loading ? <States loading error={null} reload={() => void reload()} moments={{ loading: AuthLoading, error: AuthError }}><span/></States>
    : error ? <><AuthError><p className="font-bold mb-4">{tx((errorCode && INVITE_ERRORS[errorCode]) || error)}</p></AuthError>
        <AuthPress><Link className="btn btn-primary w-full" to="/login">{tx('تسجيل الدخول')}</Link></AuthPress></>
    : <><AuthHighlight><HeroCard label={tx('مجموعة الانضمام')} value={nameOr(data?.group_name, 'مجموعة جديدة')}>
        <div>{nameOr(data?.organization_name, '')}{gradeLabel(data?.grade_level, lang) ? ` · ${gradeLabel(data?.grade_level, lang)}` : ''}</div>
        {data?.student_name ? <AuthIdle className="inline-block"><div>{tx('الدعوة باسم:')} <bdi dir="auto">{text(data.student_name)}</bdi></div></AuthIdle> : null}
      </HeroCard></AuthHighlight>
      <p role="note" className="soft-card p-4 mb-4 font-bold">
        {tx('هذا النموذج يسجل الطالب ويلحقه بالمجموعة فقط. سيصدر المركز بيانات الدخول لاحقًا ويرسلها إليك.')}</p>
      <form onSubmit={submit}>
        <Field label={tx('اسم الطالب')}><input className="input" dir="auto" required autoComplete="name" value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })}/></Field>
        <Field label={tx('رقم هاتف الطالب')}><input className="input" dir="ltr" inputMode="tel" autoComplete="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })}/></Field>
        <Field label={tx('اسم ولي الأمر')}><input className="input" dir="auto" required value={f.guardian_name} onChange={e => setF({ ...f, guardian_name: e.target.value })}/></Field>
        <Field label={tx('رقم هاتف ولي الأمر')}><input className="input" dir="ltr" inputMode="tel" required value={f.guardian_phone} onChange={e => setF({ ...f, guardian_phone: e.target.value })}/></Field>
        <Field label={tx('صلة القرابة')}><input className="input" dir="auto" value={f.relationship} onChange={e => setF({ ...f, relationship: e.target.value })}/></Field>
        {consentText && <div className="soft-card p-4 mb-4"><p className="font-semibold mb-3" dir="auto">{consentText}</p>
          <label className="flex items-center gap-3 font-bold min-h-12">
            <input type="checkbox" className="h-6 w-6" required checked={accepted} onChange={e => setAccepted(e.target.checked)}/>
            {tx('أوافق على ما ورد في نص الموافقة أعلاه')}</label></div>}
        {msg && <DismissibleNotice onClose={() => setMsg(null)}
          Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{tx(msg.text)}</DismissibleNotice>}
        {busy
          ? <AuthLoading><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{tx('جارٍ التسجيل…')}</button></AuthLoading>
          : <AuthPress><button className="btn btn-primary w-full">{tx('إتمام التسجيل والانضمام')}</button></AuthPress>}
      </form></>}
  </AuthShell>
}
export function Reset() {
  const { t, tx } = useLang()
  const nav = useNavigate()
  // Reset link from the delivery message: /reset-password?token=…
  const token = new URLSearchParams(window.location.search).get('token')
  const [identifier, setIdentifier] = useState('')
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  async function request(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMsg(null)
    try { await api('/auth/password-reset/request', { method: 'POST', body: { identifier } })
      // Conditional wording only — never claim a send that may not
      // have happened (no provider configured = nothing was sent).
      setMsg({ text: 'إن وُجد حساب بهذا الرقم أو البريد، ستصلك تعليمات الاستعادة.', ok: true }) }
    catch (x) { setMsg({ text: x instanceof Error ? x.message : 'error', ok: false }) }
    finally { setBusy(false) } }
  async function confirm(e: React.FormEvent) { e.preventDefault(); setMsg(null)
    if (pw.length < 10) { setMsg({ text: 'كلمة المرور قصيرة. اختر كلمة مرور من 10 أحرف على الأقل.', ok: false }); return }
    if (pw !== pw2) { setMsg({ text: 'كلمتا المرور غير متطابقتين. أعد كتابتهما.', ok: false }); return }
    setBusy(true)
    try { await api('/auth/password-reset/confirm', { method: 'POST', body: { token, new_password: pw } })
      setMsg({ text: 'تم تعيين كلمة المرور الجديدة. سجّل الدخول بها الآن.', ok: true })
      setTimeout(() => nav('/login'), 1200) }
    catch (x) {
      const code = (x as { code?: string })?.code
      setMsg({ text: code === 'invalid_token'
        ? 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.'
        : (x instanceof Error ? x.message : 'error'), ok: false }) }
    finally { setBusy(false) } }
  return <AuthShell title={t('resetTitle')}>
    {token ? <form onSubmit={confirm}>
      <p className="font-semibold mb-4">{tx('اختر كلمة مرور جديدة لحسابك.')}</p>
      <Field label={tx('كلمة المرور الجديدة')}><PasswordInput required autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)}/></Field>
      <Field label={tx('تأكيد كلمة المرور الجديدة')}><PasswordInput required autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)}/></Field>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{tx(msg.text)}</DismissibleNotice>}
      {busy
        ? <AuthLoading><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{tx('جارٍ الحفظ…')}</button></AuthLoading>
        : <AuthPress><button className="btn btn-primary w-full">{tx('تعيين كلمة المرور الجديدة')}</button></AuthPress>}
    </form> : <form onSubmit={request}>
      <Field label={tx('رقم الهاتف أو البريد')}><input dir="ltr" className="input" required autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)}/></Field>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{tx(msg.text)}</DismissibleNotice>}
      {busy
        ? <AuthLoading><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{tx('جارٍ الإرسال…')}</button></AuthLoading>
        : <AuthPress><button className="btn btn-primary w-full">{tx('طلب تعليمات الاستعادة')}</button></AuthPress>}
      <div className="mt-2 font-bold"><Link className="inline-flex items-center min-h-12" to="/login">{tx('العودة إلى تسجيل الدخول')}</Link></div>
    </form>}
  </AuthShell>
}
export function Watch() {
  const { tx } = useLang()
  const { materialId } = useParams(); const { orgId, user, isStudent } = useAuth()
  const mat = useApi<Row>(materialId && orgId ? `/learning-materials/${materialId}?organization_id=${orgId}` : null)
  const isUpload = !mat.data || mat.data.source_type === 'upload' || !mat.data.source_type
  const watch = useApi<Row>(materialId && orgId && mat.data && isUpload
    ? `/learning-materials/${materialId}/watch?organization_id=${orgId}` : null)
  const me = useApi<Row>(orgId && isStudent ? `/me/student?organization_id=${orgId}` : null)
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const studentName = text(me.data?.full_name) || (user?.full_name ?? '')
  const orgName = org.data?.is_brand_org ? 'Be Brand' : text(org.data?.name)
  const embed = typeof mat.data?.embed_url === 'string' ? mat.data.embed_url : null
  const stream = typeof watch.data?.watch_url === 'string' ? watch.data.watch_url : null
  const loading = mat.loading || (isUpload && !!mat.data && watch.loading)
  const error = mat.errorObj ?? (isUpload ? watch.errorObj : null) ?? mat.error
  return <LessonsEnter><div><PageHead title={nameOr(mat.data?.title ?? watch.data?.title, tx('مشاهدة الدرس'))}/>
    <States loading={loading} error={error} reload={() => { void mat.reload(); void watch.reload() }}
      moments={{ loading: LessonsLoading, error: LessonsError }}>
      <LessonsHighlight><div className="relative bg-ink rounded-[28px] overflow-hidden aspect-video"
        onContextMenu={e => e.preventDefault()}>
        {embed ? <iframe title="lesson" className="absolute inset-0 w-full h-full" src={embed} allowFullScreen/>
        : stream ? <video className="absolute inset-0 w-full h-full" controls controlsList="nodownload"
            disablePictureInPicture src={stream.startsWith('http') ? stream : stream}/>
        : <div className="absolute inset-0 grid place-items-center text-white font-bold p-6 text-center">{tx('رابط المشاهدة غير متاح. حدّث الصفحة')}</div>}
        {studentName && <>
          <span data-testid="lesson-watermark" aria-hidden
            className="pointer-events-none absolute bottom-3 end-3 max-w-[75%] truncate rounded-md bg-navy/55 px-2.5 py-1 text-xs font-bold text-white/90">
            {studentName}</span>
          <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="-rotate-12 text-2xl font-extrabold text-white/10 truncate max-w-[90%]">
              {orgName ? `${studentName} · ${orgName}` : studentName}</span></span>
        </>}
      </div></LessonsHighlight>
      <LessonsProgress><p className="text-muted mt-4 font-semibold">
        {tx(isUpload ? 'الفيديو محمي بعلامة مائية تحمل اسمك ورابط موقّع ينتهي بعد 15 دقيقة. لا يمكن منع التصوير أو التسجيل منعًا كاملًا، لكن اسمك الظاهر على الشاشة يتبع أي تسريب.'
          : 'هذا درس برابط خارجي: العلامة المائية التي تحمل اسمك ظاهرة فوق المشغّل، لكن المنصة الخارجية لا تمنع التصوير أو التسجيل، واسمك يتبع أي تسريب.')}
      </p></LessonsProgress>
    </States></div></LessonsEnter>
}
export function NotFound() {
  const { t, tx } = useLang()
  return <AuthShell title={t('notFoundTitle')}><ErrorsEnter><div>
    <ErrorsEmpty><p className="font-bold mb-4">{tx('هذا الرابط غير موجود أو نُقل إلى عنوان آخر')}</p></ErrorsEmpty>
    <ErrorsPress><Link className="btn btn-primary w-full" to="/">{tx('العودة إلى الرئيسية')}</Link></ErrorsPress>
  </div></ErrorsEnter></AuthShell>
}
