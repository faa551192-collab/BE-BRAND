import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { countLabel, membersAr, nameOr, organizationsAr, requestsAr, roleLabel, text } from '../lib/format'
import { useLang } from '../lib/i18n'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, StatusChip, Avatar, Bidi, DismissibleNotice, PasswordInput } from '../components/ui'
// Motion wiring per screen domain (platform / subscription / admin /
// profile), Settings on the password form, Upload on the avatar card,
// Lists on member rows. Msg notices: Success/Error in, Exit on dismiss.
import { PlatformEnter } from '../motion/domains/platform/PlatformEnter'
import { PlatformPress } from '../motion/domains/platform/PlatformPress'
import { PlatformHighlight } from '../motion/domains/platform/PlatformHighlight'
import { PlatformSuccess } from '../motion/domains/platform/PlatformSuccess'
import { PlatformError } from '../motion/domains/platform/PlatformError'
import { PlatformLoading } from '../motion/domains/platform/PlatformLoading'
import { PlatformEmpty } from '../motion/domains/platform/PlatformEmpty'
import { PlatformExit } from '../motion/domains/platform/PlatformExit'
import { PlatformIdle } from '../motion/domains/platform/PlatformIdle'
import { SubscriptionEnter } from '../motion/domains/subscription/SubscriptionEnter'
import { SubscriptionHighlight } from '../motion/domains/subscription/SubscriptionHighlight'
import { AdminEnter } from '../motion/domains/admin/AdminEnter'
import { AdminPress } from '../motion/domains/admin/AdminPress'
import { AdminHighlight } from '../motion/domains/admin/AdminHighlight'
import { AdminSuccess } from '../motion/domains/admin/AdminSuccess'
import { AdminError } from '../motion/domains/admin/AdminError'
import { AdminLoading } from '../motion/domains/admin/AdminLoading'
import { AdminEmpty } from '../motion/domains/admin/AdminEmpty'
import { AdminExit } from '../motion/domains/admin/AdminExit'
import { AdminIdle } from '../motion/domains/admin/AdminIdle'
import { ProfileEnter } from '../motion/domains/profile/ProfileEnter'
import { ProfilePress } from '../motion/domains/profile/ProfilePress'
import { ProfileHighlight } from '../motion/domains/profile/ProfileHighlight'
import { ProfileSuccess } from '../motion/domains/profile/ProfileSuccess'
import { ProfileError } from '../motion/domains/profile/ProfileError'
import { ProfileExit } from '../motion/domains/profile/ProfileExit'
import { ProfileIdle } from '../motion/domains/profile/ProfileIdle'
import { SettingsEnter } from '../motion/domains/settings/SettingsEnter'
import { SettingsHighlight } from '../motion/domains/settings/SettingsHighlight'
import { UploadEnter } from '../motion/domains/upload/UploadEnter'
import { UploadPress } from '../motion/domains/upload/UploadPress'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { ListsHighlight } from '../motion/domains/lists/ListsHighlight'
import { FormsHighlight } from '../motion/domains/forms/FormsHighlight'
function Rows({ rows, cols, onRole }: { rows: Row[]; cols: string[]
  onRole?: (r: Row, role: string) => void }) {
  const { lang, tx } = useLang()
  const cellText = (r: Row, c: string) =>
    c === 'role' ? roleLabel(r[c], lang) : text(r[c], lang)
  return <ListsEnter><div className="grid gap-3 min-w-0">{rows.map((r,i) => {
    const row = <div className="row-card p-4 flex items-center gap-3 min-w-0 max-w-full">
      <Avatar name={nameOr(r[cols[0]], tx('بدون اسم'))} src={r.avatar_url ?? r.photo_url} size={48}/>
      <span className="flex-1 min-w-0"><span className="font-extrabold block truncate">{nameOr(r[cols[0]], tx('بدون اسم'))}</span>
      <span className="text-muted font-semibold text-sm">{cols.slice(1)
        .map(c=>cellText(r,c)).filter(v=>v && v!=='—').join(' · ')}</span></span>
      {onRole && <label className="flex-none min-w-0 max-w-[45%]"><span className="sr-only">{tx('الدور')}</span>
        <select className="input w-full min-h-12" value={String(r.role ?? '')}
          aria-label={`${tx('تعديل دور')} ${nameOr(r[cols[0]], tx('بدون اسم'))}`}
          onChange={e => onRole(r, e.target.value)}>
          {['STUDENT','PARENT','TEACHER','ADMIN','ASSISTANT','ORGANIZATION_OWNER'].map(role =>
            <option key={role} value={role}>{roleLabel(role, lang)}</option>)}
        </select></label>}</div>
    return i === 0
      ? <ListsHighlight key={String(r.id ?? i)}>{row}</ListsHighlight>
      : <div key={String(r.id ?? i)}>{row}</div>
  })}</div></ListsEnter>
}
export function Platform() {
  const { tx, lang } = useLang()
  const health = useApi<Row>('/platform/system-health')
  const trials = useApi<Page<Row>>('/platform/trial-applications?per_page=50')
  const rows = trials.data?.items ?? []
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  async function act(id: unknown, verb: string) {
    const reason = (reasons[String(id)] ?? '').trim()
    if (verb === 'reject' && !reason) { setMsg({ text: 'اكتب سبب الرفض أولًا', ok: false }); return }
    try { await api(`/platform/trial-applications/${String(id)}/${verb}`, { method:'POST', body: verb === 'reject' ? { reason } : {} })
      setMsg({ text: verb === 'approve' ? 'تم الاعتماد' : 'تم الرفض', ok: true }); await trials.reload() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  return <PlatformEnter><div><PageHead title="إدارة المنصة" sub="طلبات الشهر المجاني وحالة النظام"/>
    <PlatformHighlight><HeroCard label="طلبات بانتظار القرار" value={countLabel(trials.data?.total ?? rows.length, requestsAr, ['No requests', '1 request', 'requests'], lang)}>
      <PlatformIdle className="inline-block"><div>{tx('حالة النظام:')} {text(health.data?.status ?? health.data?.database, lang) || tx('جارٍ الفحص')}</div></PlatformIdle></HeroCard></PlatformHighlight>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? PlatformSuccess : PlatformError} ExitMoment={PlatformExit}>{tx(msg.text)}</DismissibleNotice>}
    <States loading={trials.loading} error={trials.errorObj ?? trials.error} empty={rows.length===0} reload={() => void trials.reload()}
      moments={{ loading: PlatformLoading, error: PlatformError, empty: PlatformEmpty }}>
      {rows.map(r => <div key={String(r.id)} className="rowline py-4">
        <div className="font-extrabold">{nameOr(r.full_name ?? r.name, tx('بدون اسم'))}</div>
        <div className="text-muted font-semibold flex items-center gap-2"><Bidi>{text(r.phone)}</Bidi> <StatusChip value={r.status}/></div>
        <label className="block mt-2"><span className="sr-only">{tx('سبب الرفض')}</span>
          <input className="input w-full min-h-12" dir="auto" value={reasons[String(r.id)] ?? ''}
            placeholder={tx('سبب الرفض (عند الرفض فقط)')}
            onChange={e => setReasons(prev => ({ ...prev, [String(r.id)]: e.target.value }))}/></label>
        <div className="flex gap-2 mt-2"><PlatformPress className="inline-block"><button className="btn btn-primary" onClick={() => void act(r.id,'approve')}>{tx('اعتماد')}</button></PlatformPress>
        <PlatformPress className="inline-block"><button className="btn btn-soft" onClick={() => void act(r.id,'reject')}>{tx('رفض')}</button></PlatformPress></div></div>)}
    </States></div></PlatformEnter>
}
// Batch E (owner decision E1b, Dec 16 2026): the pilot is free and
// paid-subscription purchase is not built yet. This screen is an
// honest coming-soon state — no prices as a live offer, no purchase
// buttons, and no API call at all (the old screen called the
// SUPER_ADMIN-only /platform/plans, so owners/admins saw an error).
// Backend plans/invoices stay intact and dormant until post-pilot.
export function Subscription() {
  const { tx } = useLang()
  const { isOwner } = useAuth()
  return <SubscriptionEnter><div>
    <PageHead title="خطة الاشتراك" sub="الاشتراك قيد التطوير — البايلوت مجاني حاليًا"/>
    <SubscriptionHighlight><div className="soft-card p-5">
      <span className="chip">{tx('قريبًا')}</span>
      <h2 className="text-2xl font-extrabold mt-3">{tx('الاشتراك قيد التطوير — البايلوت مجاني حاليًا')}</h2>
      <p className="text-muted font-semibold mt-2">
        {tx('الاستخدام الحالي خلال فترة التجربة مجاني، ولا يلزمك أي إجراء الآن.')}</p>
      <p className="text-muted font-semibold mt-2">
        {tx('عند إتاحة الاشتراكات المدفوعة ستظهر الخطط وطريقة الاشتراك هنا.')}</p>
      {isOwner && <p role="note" className="font-bold mt-4">
        {tx('حالة اشتراكك الحالية: بايلوت مجاني — لا توجد مدفوعات مستحقة الآن.')}</p>}
    </div></SubscriptionHighlight>
  </div></SubscriptionEnter>
}
export function Organizations() {
  const { orgId, user } = useAuth(); const { lang, tx } = useLang()
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const members = useApi<Page<Row>>(orgId ? `/organizations/${orgId}/members?per_page=50` : null)
  const [form, setForm] = useState({ full_name:'', phone:'', password:'', role:'STUDENT', assistant_job:'' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  const [orgForm, setOrgForm] = useState({ name:'', phone:'', address:'' })
  const [orgBusy, setOrgBusy] = useState(false)
  useEffect(() => {
    if (org.data) setOrgForm({
      name: text(org.data.name), phone: text(org.data.phone),
      address: text(org.data.address) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.data?.id])
  async function saveOrg(e: React.FormEvent) { e.preventDefault()
    if (!orgForm.name.trim()) {
      setMsg({ text: 'حقل مطلوب: اسم المنظمة', ok: false }); return }
    const body: Record<string, string> = {}
    if (orgForm.name.trim() !== text(org.data?.name)) body.name = orgForm.name.trim()
    if (orgForm.phone.trim() !== text(org.data?.phone)) body.phone = orgForm.phone.trim()
    if (orgForm.address.trim() !== text(org.data?.address)) body.address = orgForm.address.trim()
    if (Object.keys(body).length === 0) {
      setMsg({ text: 'لا توجد تغييرات لحفظها', ok: true }); return }
    setOrgBusy(true)
    try { await api(`/organizations/${orgId}`, { method:'PATCH', body })
      setMsg({ text: 'تم حفظ التعديلات', ok: true }); await org.reload() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) }
    finally { setOrgBusy(false) } }
  async function changeRole(r: Row, role: string) {
    try { await api(`/organizations/${orgId}/members/${String(r.user_id)}`,
        { method:'PATCH', body: { role } })
      setMsg({ text: 'تم حفظ التعديلات', ok: true }); await members.reload() }
    catch (err) {
      setMsg({ text: err instanceof Error ? err.message : 'error', ok: false })
      await members.reload() } }
  async function add(e: React.FormEvent) { e.preventDefault()
    if (form.role === 'ASSISTANT' && !form.assistant_job) {
      setMsg({ text: 'اختر وظيفة المساعد أولًا', ok: false }); return }
    const body = form.role === 'ASSISTANT' ? form : { ...form, assistant_job: undefined }
    try { await api(`/organizations/${orgId}/members`, { method:'POST', body }); setMsg({ text: 'تمت إضافة العضو', ok: true }); setForm({ full_name:'', phone:'', password:'', role:'STUDENT', assistant_job:'' }); await members.reload() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  return <AdminEnter><div><PageHead title="المنظمة والأعضاء" sub={text(org.data?.name) || undefined}/>
    <AdminHighlight><HeroCard label="إجمالي الأعضاء" value={countLabel(members.data?.total ?? members.data?.items.length ?? 0, membersAr, ['No members', '1 member', 'members'], lang)}>
      <AdminIdle className="inline-block"><div>{countLabel(user?.memberships.length ?? 0, organizationsAr, ['No organizations', '1 organization', 'organizations'], lang)} {tx('في حسابك')}{org.data?.slug ? <> {tx('· الرابط:')} <Bidi className="break-all">/o/{String(org.data.slug)}</Bidi></> : ''}</div></AdminIdle></HeroCard></AdminHighlight>
    <form onSubmit={saveOrg} className="rounded-3xl soft-card p-5 mb-5" noValidate>
      <h2 className="text-xl font-extrabold mb-3">{tx('تعديل بيانات المنظمة')}</h2>
      <Field label="اسم المنظمة"><input className="input" required dir="auto" value={orgForm.name} onChange={e=>setOrgForm({...orgForm,name:e.target.value})}/></Field>
      <Field label="هاتف المنظمة"><input className="input" dir="ltr" inputMode="tel" value={orgForm.phone} onChange={e=>setOrgForm({...orgForm,phone:e.target.value})}/></Field>
      <Field label="العنوان"><input className="input" dir="auto" value={orgForm.address} onChange={e=>setOrgForm({...orgForm,address:e.target.value})}/></Field>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost flex-none min-h-12"
          onClick={() => setOrgForm({ name: text(org.data?.name),
            phone: text(org.data?.phone), address: text(org.data?.address) })}>{tx('إلغاء')}</button>
        <AdminPress className="flex-1"><button className="btn btn-primary w-full min-h-12" disabled={orgBusy}>
          {orgBusy ? tx('جارٍ التحميل…') : tx('حفظ التعديلات')}</button></AdminPress>
      </div></form>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <h2 className="text-xl font-extrabold mb-3">{tx('إضافة عضو')}</h2>
      <FormsHighlight><Field label="الاسم"><input className="input" required dir="auto" value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field></FormsHighlight>
      <Field label="رقم الهاتف"><input className="input" required dir="ltr" inputMode="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      <Field label="كلمة المرور"><input className="input" required dir="ltr" type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></Field>
      <Field label="الدور"><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>
        {['STUDENT','PARENT','TEACHER','ADMIN','ASSISTANT','ORGANIZATION_OWNER'].map(r=>
          <option key={r} value={r}>{roleLabel(r, lang)}</option>)}</select></Field>
      {form.role === 'ASSISTANT' && <Field label="وظيفة المساعد"><select className="input" required value={form.assistant_job} onChange={e=>setForm({...form,assistant_job:e.target.value})}>
        <option value="" disabled>{tx('اختر وظيفة المساعد')}</option>
        {[['attendance','الحضور'],['grades','الدرجات'],['fees','الرسوم'],['all','الكل']].map(([v,l])=>
          <option key={v} value={v}>{tx(l)}</option>)}</select></Field>}
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AdminSuccess : AdminError} ExitMoment={AdminExit}>{tx(msg.text)}</DismissibleNotice>}
      <AdminPress><button className="btn btn-primary w-full">{tx('إضافة العضو')}</button></AdminPress></form>
    <States loading={members.loading} error={members.errorObj ?? members.error} empty={(members.data?.items.length ?? 0)===0} reload={() => void members.reload()}
      moments={{ loading: AdminLoading, error: AdminError, empty: AdminEmpty }}>
      <Rows rows={members.data?.items ?? []} cols={['full_name','phone']} onRole={(r, role) => void changeRole(r, role)}/></States></div></AdminEnter>
}
export function Profile() {
  const { user, role, orgId } = useAuth(); const { lang, tx } = useLang()
  const [msg,setMsg]=useState<{ text: string; ok: boolean }|null>(null)
  const pwForm = useForm<{current_password:string;new_password:string}>({
    resolver: zodResolver(z.object({ current_password: z.string().min(1,'أدخل كلمة المرور الحالية'),
      new_password: z.string().min(8,'كلمة المرور الجديدة: 8 أحرف على الأقل') })) })
  async function change(pw: {current_password:string;new_password:string}) {
    try { await api('/auth/change-password', { method:'POST', body: pw }); setMsg({ text: 'تم تغيير كلمة المرور', ok: true }); pwForm.reset() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  async function uploadAvatar(file: File) {
    if (!orgId) { setMsg({ text: 'اختر منظمة أولًا', ok: false }); return }
    const fd = new FormData(); fd.append('file', file)
    try { await api(`/auth/me/avatar?organization_id=${orgId}`, { method:'POST', formData: fd })
      setMsg({ text: 'تم تحديث الصورة', ok: true }) }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) }
  }
  return <ProfileEnter><div><PageHead title="الحساب الشخصي" sub={roleLabel(role, lang) || undefined}/>
    <ProfileHighlight><section className="soft-card p-4 mb-4" aria-label={tx('بيانات الحساب')}><div className="font-extrabold text-xl">{nameOr(user?.full_name, tx('بدون اسم'))}</div><div className="text-muted font-semibold mt-1">{roleLabel(role, lang)}</div>{(user?.phone ?? user?.email) && <div className="mt-2 font-bold"><bdi dir="ltr">{text(user?.phone ?? user?.email)}</bdi></div>}</section></ProfileHighlight>
    <UploadEnter><div className="soft-card p-5 mb-5 flex items-center gap-4">
      <ProfileIdle className="inline-block"><Avatar name={user?.full_name} src={user?.avatar_url} size={72}/></ProfileIdle>
      <UploadPress className="inline-block"><label className="btn btn-ghost cursor-pointer">{tx('تغيير الصورة')}
        <input type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f) }}/></label></UploadPress>
    </div></UploadEnter>
    <SettingsEnter><form className="soft-card p-4" onSubmit={pwForm.handleSubmit(change)} noValidate><SettingsHighlight><Field label="كلمة المرور الحالية"><PasswordInput autoComplete="current-password" {...pwForm.register('current_password')}/>{pwForm.formState.errors.current_password && <span role="alert" className="text-sm font-bold">{tx(pwForm.formState.errors.current_password.message ?? '')}</span>}</Field></SettingsHighlight>
    <Field label="كلمة المرور الجديدة"><PasswordInput autoComplete="new-password" {...pwForm.register('new_password')}/>{pwForm.formState.errors.new_password && <span role="alert" className="text-sm font-bold">{tx(pwForm.formState.errors.new_password.message ?? '')}</span>}</Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? ProfileSuccess : ProfileError} ExitMoment={ProfileExit}>{tx(msg.text)}</DismissibleNotice>}
    <ProfilePress><button className="btn btn-primary w-full">{tx('تغيير كلمة المرور')}</button></ProfilePress></form></SettingsEnter></div></ProfileEnter>
}
