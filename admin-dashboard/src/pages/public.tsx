import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { gradeLabel, nameOr, text } from '../lib/format'
import { Eye, EyeOff } from 'lucide-react'
import type { Row } from '../lib/types'
import { PageHead, HeroCard, Money, States, Field, StatusChip, DismissibleNotice } from '../components/ui'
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
  return <main className="min-h-dvh bg-white px-4 py-10"><AuthEnter className="max-w-md mx-auto"><div>
    <div className="hero-card p-6 mb-6 flex items-center gap-4">
      <AuthIdle className="inline-block"><span aria-hidden className="h-14 w-14 rounded-full bg-white text-ink grid place-items-center text-2xl font-black">B</span></AuthIdle>
      <AuthHighlight><div><div className="font-extrabold text-xl">BE•BRAND</div>
      <div className="text-white/60 font-semibold text-sm">إنجليزي إعدادي — من غير لخبطة</div></div></AuthHighlight>
    </div>
    <PageHead title={title}/>{children}</div></AuthEnter></main>
}
export function Login() {
  const { login } = useAuth(); const nav = useNavigate()
  const [id, setId] = useState(''); const [pw, setPw] = useState(''); const [show, setShow] = useState(false)
  const [err, setErr] = useState<string|null>(null); const [busy, setBusy] = useState(false); const [totp, setTotp] = useState<string|null>(null); const [code, setCode] = useState('')
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); setErr(null)
    try {
      if (totp) { await api('/auth/login/totp', { method:'POST', body:{ challenge_token: totp, code } }); location.href = '/'; return }
      const challenge = await login(id, pw)
      if (challenge) setTotp(challenge); else nav('/')
    } catch (x) { setErr(x instanceof Error ? x.message : 'error') } finally { setBusy(false) } }
  return <AuthShell title="أهلًا بيك تاني"><form onSubmit={submit}>
    {!totp ? <><FormsHighlight><Field label="رقم الهاتف أو البريد"><input className="input" required autoComplete="username" value={id} onChange={e=>setId(e.target.value)}/></Field></FormsHighlight>
    <Field label="كلمة المرور"><div className="flex gap-2"><input className="input" required type={show?'text':'password'} autoComplete="current-password" value={pw} onChange={e=>setPw(e.target.value)}/>
    <button type="button" className="btn btn-soft" onClick={() => setShow(s=>!s)} aria-label={show?'إخفاء كلمة المرور':'إظهار كلمة المرور'}>{show?<EyeOff size={19} aria-hidden/>:<Eye size={19} aria-hidden/>}{show?'إخفاء':'إظهار'}</button></div></Field></>
    : <AuthProgress><Field label="كود التحقق"><input className="input" required inputMode="numeric" value={code} onChange={e=>setCode(e.target.value)}/></Field></AuthProgress>}
    {err && <DismissibleNotice onClose={() => setErr(null)} Moment={AuthError} ExitMoment={AuthExit}>{err}</DismissibleNotice>}
    {busy
      ? <AuthLoading><button className="btn btn-primary w-full" disabled>جاري الدخول…</button></AuthLoading>
      : <AuthPress><button className="btn btn-primary w-full">تسجيل الدخول</button></AuthPress>}
    <div className="flex justify-between mt-5 font-bold"><Link to="/reset">نسيت كلمة المرور؟</Link><Link to="/apply">مدرس؟ شهر مجاني</Link></div>
  </form></AuthShell>
}
export function PublicOrg() {
  const { slug } = useParams()
  const { data, error, loading, reload } = useApi<Row>(slug ? `/public/orgs/${slug}` : null)
  const groups = (data?.groups as Row[] | undefined) ?? []
  return <main className="min-h-dvh bg-white px-4 py-8"><IdentityEnter className="max-w-2xl mx-auto"><div>
    <States loading={loading} error={error} reload={() => void reload()}
      moments={{ loading: IdentityLoading, error: IdentityError }}>
      <PageHead title={text(data?.name)} sub={text(data?.welcome_line ?? data?.address)}/>
      <IdentityHighlight><HeroCard label="المجموعات والرسوم" value={groups.length ? String(groups.length) : '—'}>
        <IdentityIdle className="inline-block"><div>{text(data?.phone)}</div></IdentityIdle></HeroCard></IdentityHighlight>
      {groups.length === 0
        ? <IdentityEmpty><p className="font-bold">لا توجد مجموعات مفتوحة للحجز حاليًا</p></IdentityEmpty>
        : <div className="grid gap-3">{groups.map((g,i) =>
          <GroupsPress key={i}><div className="row-card p-4 flex items-center justify-between gap-3">
            <span><b>{nameOr(g.name, 'مجموعة بدون اسم')}</b>
              {gradeLabel(g.grade_level) && <span className="text-muted font-semibold block text-sm">{gradeLabel(g.grade_level)}</span>}</span>
            <span className="status status-light"><Money piasters={g.monthly_fee_piasters}/></span></div></GroupsPress>)}</div>}
      <WhatsAppPress className="mt-6"><a className="btn btn-primary w-full" href={data?.phone ? `https://wa.me/2${String(data.phone).replace(/\D/g,'')}` : '#'}>احجز مكانك واتساب</a></WhatsAppPress>
      <AuthPress className="mt-3"><Link className="btn btn-soft w-full" to="/login">تسجيل الدخول</Link></AuthPress>
      <p className="text-center text-faint mt-6">Powered by Be Brand</p>
    </States></div></IdentityEnter></main>
}
export function TrialApply() {
  const [f, setF] = useState({ full_name:'', phone:'', organization_name:'' }); const [msg,setMsg]=useState<{ text: string; ok: boolean }|null>(null)
  async function submit(e: React.FormEvent) { e.preventDefault()
    try { await api('/trial-applications', { method:'POST', body:f }); setMsg({ text: 'وصل طلبك — هنراجعه ونكلمك', ok: true }) }
    catch (x) { setMsg({ text: x instanceof Error ? x.message : 'error', ok: false }) } }
  return <AuthShell title="شهرك المجاني يبدأ هنا"><form onSubmit={submit}>
    <FormsHighlight><Field label="الاسم"><input className="input" required value={f.full_name} onChange={e=>setF({...f,full_name:e.target.value})}/></Field></FormsHighlight>
    <Field label="رقم الهاتف"><input className="input" required inputMode="tel" value={f.phone} onChange={e=>setF({...f,phone:e.target.value})}/></Field>
    <Field label="اسم المركز"><input className="input" value={f.organization_name} onChange={e=>setF({...f,organization_name:e.target.value})}/></Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{msg.text}</DismissibleNotice>}
    <AuthPress><button className="btn btn-primary w-full">قدّم الطلب</button></AuthPress></form></AuthShell>
}
export function Invite() {
  const { token } = useParams(); const { data, error, loading, reload } = useApi<Row>(token ? `/invites/${token}` : null)
  return <AuthShell title="دعوتك وصلت"><States loading={loading} error={error} reload={() => void reload()}
      moments={{ loading: AuthLoading, error: AuthError }}>
    <AuthHighlight><HeroCard label="المجموعة" value={nameOr(data?.group_name ?? data?.organization_name, 'مجموعتك')}>
      <AuthIdle className="inline-block"><StatusChip value={data?.status}/></AuthIdle></HeroCard></AuthHighlight>
    <AuthPress><Link className="btn btn-primary w-full" to="/login">سجل دخول للانضمام</Link></AuthPress></States></AuthShell>
}
export function Reset() {
  const [phone,setPhone]=useState(''); const [msg,setMsg]=useState<{ text: string; ok: boolean }|null>(null)
  async function submit(e: React.FormEvent) { e.preventDefault()
    try { await api('/auth/password-reset/request', { method:'POST', body:{ identifier: phone } }); setMsg({ text: 'لو الرقم مسجل، هيوصلك رابط أو كود', ok: true }) }
    catch (x) { setMsg({ text: x instanceof Error ? x.message : 'error', ok: false }) } }
  return <AuthShell title="نرجع حسابك بسرعة"><form onSubmit={submit}>
    <Field label="رقم الهاتف أو البريد"><input className="input" required value={phone} onChange={e=>setPhone(e.target.value)}/></Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? AuthSuccess : AuthError} ExitMoment={AuthExit}>{msg.text}</DismissibleNotice>}
    <AuthPress><button className="btn btn-primary w-full">ابعت رابط الاستعادة</button></AuthPress></form></AuthShell>
}
export function Watch() {
  const { materialId } = useParams(); const { orgId, user, isStudent } = useAuth()
  const mat = useApi<Row>(materialId && orgId ? `/learning-materials/${materialId}?organization_id=${orgId}` : null)
  const isUpload = !mat.data || mat.data.source_type === 'upload' || !mat.data.source_type
  const watch = useApi<Row>(materialId && orgId && mat.data && isUpload
    ? `/learning-materials/${materialId}/watch?organization_id=${orgId}` : null)
  const me = useApi<Row>(orgId && isStudent ? `/me/student?organization_id=${orgId}` : null)
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const studentName = text(me.data?.full_name) !== '—' ? text(me.data?.full_name) : (user?.full_name ?? '')
  const orgName = org.data?.is_brand_org ? 'Be Brand' : text(org.data?.name)
  const embed = typeof mat.data?.embed_url === 'string' ? mat.data.embed_url : null
  const stream = typeof watch.data?.watch_url === 'string' ? watch.data.watch_url : null
  const loading = mat.loading || (isUpload && !!mat.data && watch.loading)
  const error = mat.error ?? (isUpload ? watch.error : null)
  return <LessonsEnter><div><PageHead title={text(mat.data?.title ?? watch.data?.title ?? 'مشاهدة الدرس')}/>
    <States loading={loading} error={error} reload={() => { void mat.reload(); void watch.reload() }}
      moments={{ loading: LessonsLoading, error: LessonsError }}>
      <LessonsHighlight><div className="relative bg-ink rounded-[28px] overflow-hidden aspect-video"
        onContextMenu={e => e.preventDefault()}>
        {embed ? <iframe title="lesson" className="absolute inset-0 w-full h-full" src={embed} allowFullScreen/>
        : stream ? <video className="absolute inset-0 w-full h-full" controls controlsList="nodownload"
            disablePictureInPicture src={stream.startsWith('http') ? stream : stream}/>
        : <div className="absolute inset-0 grid place-items-center text-white font-bold p-6 text-center">
            رابط المشاهدة غير متاح — حدّث الصفحة</div>}
        {studentName && <>
          <span data-testid="lesson-watermark" aria-hidden
            className="pointer-events-none absolute bottom-3 end-3 max-w-[75%] truncate rounded-md bg-navy/55 px-2.5 py-1 text-xs font-bold text-white/90">
            {studentName}</span>
          <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="-rotate-12 text-2xl font-extrabold text-white/10 truncate max-w-[90%]">
              {orgName && orgName !== '—' ? `${studentName} · ${orgName}` : studentName}</span></span>
        </>}
      </div></LessonsHighlight>
      <LessonsProgress><p className="text-muted mt-4 font-semibold">
        {isUpload ? 'الفيديو محمي بعلامة مائية باسمك ورابط موقّع بينتهي بعد 15 دقيقة. التصوير أو التسجيل لا يمكن منعه 100%، لكن اسمك على الشاشة يتبع أي تسريب.'
          : 'درس برابط خارجي: العلامة المائية باسمك ظاهرة فوق المشغل، لكن المنصة الخارجية لا تمنع التصوير أو التسجيل — اسمك يتبع أي تسريب.'}
      </p></LessonsProgress>
    </States></div></LessonsEnter>
}
export function NotFound() {
  return <AuthShell title="الصفحة مش موجودة"><ErrorsEnter><div>
    <ErrorsEmpty><p className="font-bold mb-4">الرابط ده مش موجود أو اتنقل</p></ErrorsEmpty>
    <ErrorsPress><Link className="btn btn-primary w-full" to="/">ارجع للرئيسية</Link></ErrorsPress>
  </div></ErrorsEnter></AuthShell>
}
