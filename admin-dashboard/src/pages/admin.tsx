import { useState } from 'react'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { date, enumLabel, nameOr, roleLabel, text, num } from '../lib/format'
import { useLang } from '../lib/i18n'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Field, StatusChip, Avatar, Bidi, Money } from '../components/ui'
function Rows({ rows, cols }: { rows: Row[]; cols: string[] }) {
  const cellText = (r: Row, c: string) =>
    c === 'role' ? roleLabel(r[c]) : text(r[c])
  return <div className="grid gap-3">{rows.map((r,i) => <div key={String(r.id ?? i)} className="row-card p-4 flex items-center gap-3">
    <Avatar name={nameOr(r[cols[0]])} src={r.avatar_url ?? r.photo_url} size={48}/>
    <span className="flex-1 min-w-0"><span className="font-extrabold block truncate">{nameOr(r[cols[0]])}</span>
    <span className="text-muted font-semibold text-sm">{cols.slice(1)
      .map(c=>cellText(r,c)).filter(v=>v && v!=='—').join(' · ')}</span></span></div>)}</div>
}
export function Platform() {
  const health = useApi<Row>('/platform/system-health')
  const trials = useApi<Page<Row>>('/platform/trial-applications?per_page=50')
  const rows = trials.data?.items ?? []
  async function act(id: unknown, verb: string) { await api(`/platform/trial-applications/${String(id)}/${verb}`, { method:'POST' }); await trials.reload() }
  return <div><PageHead title="كل المراكز قدامك" sub="طلبات الشهر المجاني وصحة النظام"/>
    <HeroCard label="طلبات مستنية قرارك" value={String(trials.data?.total ?? 0)}>
      <div>حالة النظام: {text(health.data?.status ?? health.data?.database)}</div></HeroCard>
    <States loading={trials.loading} error={trials.error} empty={rows.length===0} reload={() => void trials.reload()}>
      {rows.map(r => <div key={String(r.id)} className="rowline py-4">
        <div className="font-extrabold">{nameOr(r.full_name ?? r.name)}</div>
        <div className="text-muted font-semibold flex items-center gap-2"><Bidi>{text(r.phone)}</Bidi> <StatusChip value={r.status}/></div>
        <div className="flex gap-2 mt-2"><button className="btn btn-primary" onClick={() => void act(r.id,'approve')}>اعتمد</button>
        <button className="btn btn-soft" onClick={() => void act(r.id,'reject')}>ارفض</button></div></div>)}
    </States></div>
}
export function Subscription() {
  const { orgId } = useAuth()
  const plans = useApi<Row[] | Page<Row>>('/platform/plans')
  const rows = Array.isArray(plans.data) ? plans.data : plans.data?.items ?? []
  const sub = useApi<Row>(orgId ? `/organizations/${orgId}/subscription` : null)
  return <div><PageHead title="اشتراكك واضح وبسيط" sub="خطط 399 / 699 / 1,299 جنيه"/>
    <HeroCard label="خطتك الحالية" value={enumLabel(sub.data?.plan_name) || text(sub.data?.plan_name ?? sub.data?.status)}>
      <div>ينتهي: {date(sub.data?.current_period_end ?? sub.data?.trial_ends_at)}</div></HeroCard>
    <States loading={plans.loading} error={plans.error} empty={rows.length===0} reload={() => void plans.reload()}>
      {rows.map(r => <div key={String(r.id)} className="soft-card p-5 mb-3">
        <div className="text-2xl font-extrabold">{enumLabel(r.name) || nameOr(r.name, 'خطة')}</div>
        <div className="text-4xl font-extrabold text-ink"><Money piasters={r.price_piasters ?? r.monthly_price_piasters}/></div>
        <div className="text-muted">طلاب: {num(r.max_students)} · تخزين: <Bidi>{num(r.storage_gb)} GB</Bidi></div></div>)}
    </States></div>
}
export function Organizations() {
  const { orgId, user } = useAuth(); const { lang } = useLang()
  const org = useApi<Row>(orgId ? `/organizations/${orgId}` : null)
  const members = useApi<Page<Row>>(orgId ? `/organizations/${orgId}/members?per_page=50` : null)
  const [form, setForm] = useState({ full_name:'', phone:'', password:'', role:'STUDENT' })
  const [msg, setMsg] = useState<string|null>(null)
  async function add(e: React.FormEvent) { e.preventDefault()
    try { await api(`/organizations/${orgId}/members`, { method:'POST', body: form }); setMsg('تمت إضافة العضو'); await members.reload() }
    catch (err) { setMsg(err instanceof Error ? err.message : 'error') } }
  return <div><PageHead title="منظمتك وأعضاؤها" sub={text(org.data?.name)}/>
    <HeroCard label="الأعضاء" value={String(members.data?.total ?? 0)}>
      <div>{user?.memberships.length ?? 0} منظمة في حسابك · الرابط: <Bidi>/o/{String(org.data?.slug ?? '—')}</Bidi></div></HeroCard>
    <form onSubmit={add} className="rounded-3xl soft-card p-5 mb-5">
      <h2 className="text-xl font-extrabold mb-3">إضافة عضو</h2>
      <Field label="الاسم"><input className="input" required value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field>
      <Field label="رقم الهاتف"><input className="input" required inputMode="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      <Field label="كلمة المرور"><input className="input" required type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></Field>
      <Field label="الدور"><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>
        {['STUDENT','PARENT','TEACHER','ADMIN','ASSISTANT','ORGANIZATION_OWNER'].map(r=>
          <option key={r} value={r}>{roleLabel(r, lang)}</option>)}</select></Field>
      {msg && <div role="status" className="mb-3 font-bold">{msg}</div>}
      <button className="btn btn-primary w-full">إضافة العضو</button></form>
    <States loading={members.loading} error={members.error} empty={(members.data?.items.length ?? 0)===0} reload={() => void members.reload()}>
      <Rows rows={members.data?.items ?? []} cols={['full_name','phone','role']}/></States></div>
}
export function Profile() {
  const { user, role } = useAuth(); const { lang } = useLang()
  const [pw, setPw] = useState({ current_password:'', new_password:'' }); const [msg,setMsg]=useState<string|null>(null)
  async function change(e: React.FormEvent) { e.preventDefault()
    try { await api('/auth/change-password', { method:'POST', body: pw }); setMsg('تم تغيير كلمة المرور') }
    catch (err) { setMsg(err instanceof Error ? err.message : 'error') } }
  async function uploadAvatar(file: File) {
    // Avatar endpoint when the backend ships it; honest fallback until then.
    for (const path of ['/auth/avatar', '/me/avatar', '/users/me/avatar']) {
      const fd = new FormData(); fd.append('file', file)
      try { await api(path, { method:'POST', formData: fd }); setMsg('تم تحديث الصورة'); return }
      catch { /* try next candidate */ }
    }
    setMsg('رفع الصورة غير متاح على الخادم بعد — صورتك الحالية بالأحرف الأولى')
  }
  return <div><PageHead title="حسابك في أمان" sub={roleLabel(role, lang)}/>
    <HeroCard label={user?.full_name ?? ''} value={text(user?.phone ?? user?.email)}><div>{roleLabel(role, lang)}</div></HeroCard>
    <div className="soft-card p-5 mb-5 flex items-center gap-4">
      <Avatar name={user?.full_name} src={user?.avatar_url} size={72}/>
      <label className="btn btn-ghost cursor-pointer">تغيير الصورة
        <input type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f) }}/></label>
    </div>
    <form onSubmit={change}><Field label="كلمة المرور الحالية"><input className="input" type="password" required value={pw.current_password} onChange={e=>setPw({...pw,current_password:e.target.value})}/></Field>
    <Field label="كلمة المرور الجديدة"><input className="input" type="password" required value={pw.new_password} onChange={e=>setPw({...pw,new_password:e.target.value})}/></Field>
    {msg && <div role="status" className="mb-3 font-bold">{msg}</div>}<button className="btn btn-primary w-full">تغيير كلمة المرور</button></form></div>
}
