import { useState } from 'react'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { date, enumLabel, nameOr, roleLabel, text, num } from '../lib/format'
import { useLang } from '../lib/i18n'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, StatusChip, Avatar, Bidi, Money, DismissibleNotice } from '../components/ui'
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
import { SubscriptionPress } from '../motion/domains/subscription/SubscriptionPress'
import { SubscriptionHighlight } from '../motion/domains/subscription/SubscriptionHighlight'
import { SubscriptionLoading } from '../motion/domains/subscription/SubscriptionLoading'
import { SubscriptionEmpty } from '../motion/domains/subscription/SubscriptionEmpty'
import { SubscriptionError } from '../motion/domains/subscription/SubscriptionError'
import { SubscriptionIdle } from '../motion/domains/subscription/SubscriptionIdle'
import { SubscriptionProgress } from '../motion/domains/subscription/SubscriptionProgress'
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
import { Ribbon } from '../motion/highlighters/Ribbon'
function Rows({ rows, cols }: { rows: Row[]; cols: string[] }) {
  const cellText = (r: Row, c: string) =>
    c === 'role' ? roleLabel(r[c]) : text(r[c])
  return <ListsEnter><div className="grid gap-3">{rows.map((r,i) => {
    const row = <div className="row-card p-4 flex items-center gap-3">
      <Avatar name={nameOr(r[cols[0]])} src={r.avatar_url ?? r.photo_url} size={48}/>
      <span className="flex-1 min-w-0"><span className="font-extrabold block truncate">{nameOr(r[cols[0]])}</span>
      <span className="text-muted font-semibold text-sm">{cols.slice(1)
        .map(c=>cellText(r,c)).filter(v=>v && v!=='—').join(' · ')}</span></span></div>
    return i === 0
      ? <ListsHighlight key={String(r.id ?? i)}>{row}</ListsHighlight>
      : <div key={String(r.id ?? i)}>{row}</div>
  })}</div></ListsEnter>
}
export function Platform() {
  const health = useApi<Row>('/platform/system-health')
  const trials = useApi<Page<Row>>('/platform/trial-applications?per_page=50')
  const rows = trials.data?.items ?? []
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  async function act(id: unknown, verb: string) {
    try { await api(`/platform/trial-applications/${String(id)}/${verb}`, { method:'POST' })
      setMsg({ text: verb === 'approve' ? 'تم الاعتماد' : 'تم الرفض', ok: true }); await trials.reload() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  return <PlatformEnter><div><PageHead title="كل المراكز قدامك" sub="طلبات الشهر المجاني وصحة النظام"/>
    <PlatformHighlight><HeroCard label="طلبات مستنية قرارك" value={String(trials.data?.total ?? 0)}>
      <PlatformIdle className="inline-block"><div>حالة النظام: {text(health.data?.status ?? health.data?.database)}</div></PlatformIdle></HeroCard></PlatformHighlight>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? PlatformSuccess : PlatformError} ExitMoment={PlatformExit}>{msg.text}</DismissibleNotice>}
    <States loading={trials.loading} error={trials.error} empty={rows.length===0} reload={() => void trials.reload()}
      moments={{ loading: PlatformLoading, error: PlatformError, empty: PlatformEmpty }}>
      {rows.map(r => <div key={String(r.id)} className="rowline py-4">
        <div className="font-extrabold">{nameOr(r.full_name ?? r.name)}</div>
        <div className="text-muted font-semibold flex items-center gap-2"><Bidi>{text(r.phone)}</Bidi> <StatusChip value={r.status}/></div>
        <div className="flex gap-2 mt-2"><PlatformPress className="inline-block"><button className="btn btn-primary" onClick={() => void act(r.id,'approve')}>اعتمد</button></PlatformPress>
        <PlatformPress className="inline-block"><button className="btn btn-soft" onClick={() => void act(r.id,'reject')}>ارفض</button></PlatformPress></div></div>)}
    </States></div></PlatformEnter>
}
export function Subscription() {
  const { orgId } = useAuth()
  const plans = useApi<Row[] | Page<Row>>('/platform/plans')
  const rows = Array.isArray(plans.data) ? plans.data : plans.data?.items ?? []
  const sub = useApi<Row>(orgId ? `/organizations/${orgId}/subscription` : null)
  return <SubscriptionEnter><div><PageHead title="اشتراكك واضح وبسيط" sub="خطط 399 / 699 / 1,299 جنيه"/>
    <SubscriptionHighlight><HeroCard label="خطتك الحالية" value={enumLabel(sub.data?.plan_name) || text(sub.data?.plan_name ?? sub.data?.status)}>
      <SubscriptionIdle className="inline-block"><div>ينتهي: {date(sub.data?.current_period_end ?? sub.data?.trial_ends_at)}</div></SubscriptionIdle></HeroCard></SubscriptionHighlight>
    <States loading={plans.loading} error={plans.error} empty={rows.length===0} reload={() => void plans.reload()}
      moments={{ loading: SubscriptionLoading, error: SubscriptionError, empty: SubscriptionEmpty }}>
      {rows.map(r => <SubscriptionPress key={String(r.id)} className="mb-3"><div className="soft-card p-5">
        <Ribbon><div className="text-2xl font-extrabold">{enumLabel(r.name) || nameOr(r.name, 'خطة')}</div></Ribbon>
        <SubscriptionProgress><div className="text-4xl font-extrabold text-ink"><Money piasters={r.price_piasters ?? r.monthly_price_piasters}/></div></SubscriptionProgress>
        <div className="text-muted">طلاب: {num(r.max_students)} · تخزين: <Bidi>{num(r.storage_gb)} GB</Bidi></div></div></SubscriptionPress>)}
    </States></div></SubscriptionEnter>
}
export function Organizations() {
  const { orgId, user } = useAuth(); const { lang } = useLang()
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const members = useApi<Page<Row>>(orgId ? `/organizations/${orgId}/members?per_page=50` : null)
  const [form, setForm] = useState({ full_name:'', phone:'', password:'', role:'STUDENT' })
  const [msg, setMsg] = useState<{ text: string; ok: boolean }|null>(null)
  async function add(e: React.FormEvent) { e.preventDefault()
    try { await api(`/organizations/${orgId}/members`, { method:'POST', body: form }); setMsg({ text: 'تمت إضافة العضو', ok: true }); await members.reload() }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  return <AdminEnter><div><PageHead title="منظمتك وأعضاؤها" sub={text(org.data?.name)}/>
    <AdminHighlight><HeroCard label="الأعضاء" value={String(members.data?.total ?? 0)}>
      <AdminIdle className="inline-block"><div>{user?.memberships.length ?? 0} منظمة في حسابك · الرابط: <Bidi>/o/{String(org.data?.slug ?? '—')}</Bidi></div></AdminIdle></HeroCard></AdminHighlight>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <h2 className="text-xl font-extrabold mb-3">إضافة عضو</h2>
      <FormsHighlight><Field label="الاسم"><input className="input" required value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field></FormsHighlight>
      <Field label="رقم الهاتف"><input className="input" required inputMode="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      <Field label="كلمة المرور"><input className="input" required type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></Field>
      <Field label="الدور"><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>
        {['STUDENT','PARENT','TEACHER','ADMIN','ASSISTANT','ORGANIZATION_OWNER'].map(r=>
          <option key={r} value={r}>{roleLabel(r, lang)}</option>)}</select></Field>
      {msg && <DismissibleNotice onClose={() => setMsg(null)}
        Moment={msg.ok ? AdminSuccess : AdminError} ExitMoment={AdminExit}>{msg.text}</DismissibleNotice>}
      <AdminPress><button className="btn btn-primary w-full">إضافة العضو</button></AdminPress></form>
    <States loading={members.loading} error={members.error} empty={(members.data?.items.length ?? 0)===0} reload={() => void members.reload()}
      moments={{ loading: AdminLoading, error: AdminError, empty: AdminEmpty }}>
      <Rows rows={members.data?.items ?? []} cols={['full_name','phone','role']}/></States></div></AdminEnter>
}
export function Profile() {
  const { user, role } = useAuth(); const { lang } = useLang()
  const [pw, setPw] = useState({ current_password:'', new_password:'' }); const [msg,setMsg]=useState<{ text: string; ok: boolean }|null>(null)
  async function change(e: React.FormEvent) { e.preventDefault()
    try { await api('/auth/change-password', { method:'POST', body: pw }); setMsg({ text: 'تم تغيير كلمة المرور', ok: true }) }
    catch (err) { setMsg({ text: err instanceof Error ? err.message : 'error', ok: false }) } }
  async function uploadAvatar(file: File) {
    // Avatar endpoint when the backend ships it; honest fallback until then.
    for (const path of ['/auth/avatar', '/me/avatar', '/users/me/avatar']) {
      const fd = new FormData(); fd.append('file', file)
      try { await api(path, { method:'POST', formData: fd }); setMsg({ text: 'تم تحديث الصورة', ok: true }); return }
      catch { /* try next candidate */ }
    }
    setMsg({ text: 'رفع الصورة غير متاح على الخادم بعد — صورتك الحالية بالأحرف الأولى', ok: false })
  }
  return <ProfileEnter><div><PageHead title="حسابك في أمان" sub={roleLabel(role, lang)}/>
    <ProfileHighlight><HeroCard label={user?.full_name ?? ''} value={text(user?.phone ?? user?.email)}><div>{roleLabel(role, lang)}</div></HeroCard></ProfileHighlight>
    <UploadEnter><div className="soft-card p-5 mb-5 flex items-center gap-4">
      <ProfileIdle className="inline-block"><Avatar name={user?.full_name} src={user?.avatar_url} size={72}/></ProfileIdle>
      <UploadPress className="inline-block"><label className="btn btn-ghost cursor-pointer">تغيير الصورة
        <input type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f) }}/></label></UploadPress>
    </div></UploadEnter>
    <SettingsEnter><form onSubmit={change}><SettingsHighlight><Field label="كلمة المرور الحالية"><input className="input" type="password" required value={pw.current_password} onChange={e=>setPw({...pw,current_password:e.target.value})}/></Field></SettingsHighlight>
    <Field label="كلمة المرور الجديدة"><input className="input" type="password" required value={pw.new_password} onChange={e=>setPw({...pw,new_password:e.target.value})}/></Field>
    {msg && <DismissibleNotice onClose={() => setMsg(null)}
      Moment={msg.ok ? ProfileSuccess : ProfileError} ExitMoment={ProfileExit}>{msg.text}</DismissibleNotice>}
    <ProfilePress><button className="btn btn-primary w-full">تغيير كلمة المرور</button></ProfilePress></form></SettingsEnter></div></ProfileEnter>
}
