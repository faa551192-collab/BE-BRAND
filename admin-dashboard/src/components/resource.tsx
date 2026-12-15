import { useMemo, useState } from 'react'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { text, date, enumLabel, fieldLabel, fieldValue, gradeLabel, nameOr } from '../lib/format'
import { Check, ChevronLeft, Plus } from 'lucide-react'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Dialog, Field, SearchCapsule, StatusChip, Avatar, Money } from './ui'
import { m } from 'motion/react'
import { Stagger, staggerItem } from './motion'
export interface Col { key: string; label: string; kind?: 'text'|'date'|'money'|'status' }
export interface FField { key: string; label: string; type?: string; required?: boolean; options?: (string | [string, string])[] }
export interface ResourceCfg {
  title: string; sub: string; endpoint: string; orgParam?: boolean
  cols: Col[]; fields?: FField[]; canCreate?: boolean; canDelete?: boolean
  heroLabel: string; heroOf?: (rows: Row[], total: number) => string
  extraQuery?: Record<string,string>
  /** fee_status filter chips (students/finance); sent as fee_status + status */
  feeFilter?: boolean
  /** generic status filter chips for this endpoint */
  statusFilter?: string[]
  avatar?: boolean
  /** Human title when a row's name fields are all empty (never '—'). */
  nameFallback?: string
}
const FEE_FILTERS: [string, string][] = [
  ['', 'الكل'], ['paid', 'مدفوع'], ['partial', 'جزئي'], ['overdue', 'متأخر'], ['waived', 'معفي'],
]
// Backend rows name the same fact differently per endpoint
// (a fee row may carry full_name, not student_name): resolve the
// aliases so a finance row is titled by its student, never '—'.
const ALIASES: Record<string, string[]> = {
  student_name: ['full_name', 'name', 'student_full_name'],
  full_name: ['student_name', 'name'],
  name: ['full_name', 'title'],
  title: ['name', 'full_name'],
  amount_piasters: ['amount', 'total_piasters', 'fee_piasters', 'paid_piasters'],
  monthly_fee_piasters: ['fee_piasters', 'amount_piasters'],
  due_date: ['due_at', 'created_at'],
  status: ['fee_status'],
  fee_status: ['status'],
  group_name: ['group', 'name'],
}
const rawOf = (r: Row, key: string): unknown => {
  // A fee row's meaningful status is fee_status (paid/late), not the
  // generic record status (active) the backend also sends.
  if (key === 'status' && r.fee_status) return r.fee_status
  if (r[key] !== null && r[key] !== undefined && r[key] !== '') return r[key]
  for (const alt of ALIASES[key] ?? [])
    if (r[alt] !== null && r[alt] !== undefined && r[alt] !== '') return r[alt]
  const nested = r.student as Row | undefined
  if (nested && typeof nested === 'object')
    return nested.full_name ?? nested.name
  return undefined
}
const cell = (r: Row, c: Col): string => {
  const v = rawOf(r, c.key)
  if (c.kind === 'date') return date(v)
  if (c.key === 'grade_level') return gradeLabel(v) || '—'
  return text(v)
}
const cellNode = (r: Row, c: Col) => c.kind === 'status'
  ? <StatusChip value={rawOf(r, c.key)}/>
  : c.kind === 'money' ? <Money piasters={rawOf(r, c.key)}/>
  : <>{cell(r, c)}</>

export function ResourcePage({ cfg }: { cfg: ResourceCfg }) {
  const { orgId } = useAuth(); const { t } = useLang()
  const [q, setQ] = useState(''); const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false); const [detail, setDetail] = useState<Row|null>(null)
  const [form, setForm] = useState<Record<string,string>>({}); const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState<string|null>(null); const [notice, setNotice] = useState<string|null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false); const [fee, setFee] = useState(''); const [status, setStatus] = useState('')
  const hasFilters = cfg.feeFilter || (cfg.statusFilter?.length ?? 0) > 0
  const path = cfg.endpoint + qs({ ...(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }),
    ...(cfg.extraQuery ?? {}), q: q || undefined, page, per_page: 50,
    ...(fee ? { fee_status: fee, status: fee } : {}),
    ...(status ? { status } : {}) })
  const { data, error, loading, reload } = useApi<Page<Row> | Row[]>(orgId || cfg.orgParam === false ? path : null)
  const rows = useMemo(() => {
    const all = Array.isArray(data) ? data : data?.items ?? []
    // Client-side echo of the filter: if the backend does not know
    // fee_status yet it ignores the param, so narrow here when the
    // field is present; rows without the field are kept untouched.
    return all.filter(r => {
      if (fee && 'fee_status' in r && r.fee_status != null) return r.fee_status === fee
      if (fee && 'status' in r && r.status != null && cfg.feeFilter) return r.status === fee
      if (status && 'status' in r && r.status != null) return r.status === status
      return true
    })
  }, [data, fee, status, cfg.feeFilter])
  const total = Array.isArray(data) ? data.length : data?.total ?? 0
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setFormErr(null)
    try {
      const body: Record<string, unknown> = { ...form }
      if (cfg.orgParam !== false && orgId) body.organization_id = orgId
      for (const f of cfg.fields ?? []) if (f.type === 'number' && form[f.key]) body[f.key] = Number(form[f.key])
      await api(cfg.endpoint + qs(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }), { method:'POST', body })
      setOpen(false); setForm({}); setNotice('تمت الإضافة بنجاح'); await reload()
    } catch (err) { setFormErr(err instanceof Error ? err.message : 'error') }
    finally { setBusy(false) }
  }
  async function remove(r: Row) {
    if (!confirm(t('delete') + '؟')) return
    try { await api(`${cfg.endpoint}/${String(r.id)}` + qs(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }), { method:'DELETE' }); setNotice('تم الحذف'); await reload() }
    catch (err) { setNotice(err instanceof Error ? err.message : 'error') }
  }
  const nameOf = (r: Row) => nameOr(rawOf(r, cfg.cols[0].key), cfg.nameFallback ?? 'بدون اسم')
  return <div>
    <PageHead title={cfg.title} sub={cfg.sub} action={cfg.canCreate && cfg.fields
      ? <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={19} strokeWidth={2.5} aria-hidden/>{t('add')}</button> : undefined}/>
    <HeroCard label={cfg.heroLabel} value={cfg.heroOf ? cfg.heroOf(rows, total) : String(total)}/>
    {notice && <div role="status" className="mb-4 soft-card p-4 font-bold flex items-center gap-3">
      <span aria-hidden className="h-8 w-8 rounded-full bg-ink text-white grid place-items-center"><Check size={17} strokeWidth={2.6}/></span>{notice}</div>}
    <div className="mb-4">
      <SearchCapsule value={q} placeholder={t('search')}
        onChange={v => { setQ(v); setPage(1) }}
        filterOpen={filtersOpen}
        onFilter={hasFilters ? () => setFiltersOpen(o => !o) : undefined}/>
      {hasFilters && filtersOpen && <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="فلاتر">
        {cfg.feeFilter && FEE_FILTERS.map(([v, label]) =>
          <button key={v || 'all'} className={`chip ${fee === v ? 'chip-on' : ''}`} aria-pressed={fee === v}
            onClick={() => { setFee(v); setPage(1) }}>{label}</button>)}
        {cfg.statusFilter?.map(v =>
          <button key={v} className={`chip ${status === v ? 'chip-on' : ''}`} aria-pressed={status === v}
            onClick={() => { setStatus(s => s === v ? '' : v); setPage(1) }}><StatusChip value={v}/></button>)}
      </div>}
    </div>
    <States loading={loading} error={error} empty={!loading && rows.length === 0} reload={() => void reload()}>
      <div className="hidden md:block table-wrap overflow-x-auto"><table className="w-full text-start">
        <thead><tr>{cfg.cols.map(c => <th key={c.key} className="text-start p-4">{c.label}</th>)}<th/></tr></thead>
        <tbody>{rows.map((r,i) => <tr key={String(r.id ?? i)}>
          {cfg.cols.map((c, j) => <td key={c.key} className="p-4">
            {j === 0 && cfg.avatar
              ? <span className="flex items-center gap-3 font-bold">
                  <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={40} soft/>{nameOf(r)}</span>
              : cellNode(r, c)}</td>)}
          <td className="p-4 whitespace-nowrap"><button className="chip" onClick={() => setDetail(r)}>عرض</button>
          {cfg.canDelete && <button className="chip ms-2" onClick={() => void remove(r)}>{t('delete')}</button>}</td></tr>)}</tbody>
      </table></div>
      <Stagger><div className="md:hidden grid gap-3">{rows.map((r,i) =>
        <m.button variants={i < 8 ? staggerItem : undefined} whileTap={{ scale: .98 }} key={String(r.id ?? i)}
          onClick={() => setDetail(r)}
          className="row-card w-full text-start p-4 flex items-center gap-3 min-h-[72px]">
          {cfg.avatar && <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={52}/>}
          <span className="flex-1 min-w-0">
            <span className="font-extrabold block truncate">{nameOf(r)}</span>
            <span className="text-muted font-semibold text-sm flex items-center gap-1.5 truncate">
              {cfg.cols.slice(1,3)
                .filter(c => rawOf(r, c.key) !== undefined && cell(r, c) !== '—')
                .map((c, j) => <span key={c.key} className="flex items-center gap-1.5">
                  {j > 0 && <span aria-hidden>·</span>}{cellNode(r, c)}</span>)}</span>
          </span>
          {cfg.cols[3] ? cellNode(r, cfg.cols[3])
            : <span aria-hidden className="h-9 w-9 rounded-full bg-white text-ink grid place-items-center"><ChevronLeft size={19} strokeWidth={2.4}/></span>}
        </m.button>)}</div></Stagger>
      {total > 50 && <div className="flex gap-2 mt-4">
        <button className="btn btn-soft" disabled={page<=1} onClick={() => setPage(p=>p-1)}>السابق</button>
        <button className="btn btn-soft" disabled={page*50>=total} onClick={() => setPage(p=>p+1)}>التالي</button></div>}
    </States>
    <Dialog open={open} title={`${t('add')} — ${cfg.title}`} onClose={() => setOpen(false)}>
      <form onSubmit={submit}>{(cfg.fields ?? []).map(f => <Field key={f.key} label={f.label}>
        {f.options ? <select className="input" required={f.required} value={form[f.key] ?? ''} onChange={e => setForm({...form,[f.key]:e.target.value})}>
          <option value="">اختر…</option>{f.options.map(o => {
            const [value, label] = Array.isArray(o) ? o : [o, enumLabel(o) || o]
            return <option key={value} value={value}>{label}</option> })}</select>
        : <input className="input" type={f.type ?? 'text'} required={f.required} value={form[f.key] ?? ''} onChange={e => setForm({...form,[f.key]:e.target.value})}/>}
      </Field>)}
      {formErr && <div role="alert" className="mb-4 alert-mono p-4 font-bold">{formErr}</div>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? t('loading') : t('save')}</button></form>
    </Dialog>
    <Dialog open={!!detail} title={detail ? nameOf(detail) : ''} onClose={() => setDetail(null)}>
      {detail && <>
        {cfg.avatar && <div className="flex justify-center mb-4">
          <Avatar name={nameOf(detail)} src={detail.avatar_url ?? detail.photo_url} size={88}/></div>}
        <dl>{Object.entries(detail).filter(([k,v]) => v !== null && v !== '' && typeof v !== 'object'
            && !['avatar_url','photo_url'].includes(k) && !k.endsWith('_id')).slice(0,24).map(([k,v]) =>
          <div key={k} className="rowline py-3 flex justify-between gap-4">
            <dt className="text-muted font-bold">{fieldLabel(k)}</dt>
            <dd className="font-bold text-end">{k.includes('status') ? <StatusChip value={v}/> : fieldValue(k, v)}</dd></div>)}</dl>
        {cfg.canDelete && <button className="btn btn-ghost w-full mt-4"
          onClick={() => { void remove(detail); setDetail(null) }}>{t('delete')}</button>}
      </>}
    </Dialog>
  </div>
}
