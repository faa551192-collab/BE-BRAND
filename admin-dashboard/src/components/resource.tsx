import { useMemo, useState } from 'react'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { text, date, enumLabel, fieldLabel, fieldValue, gradeLabel, nameOr } from '../lib/format'
import { Check, ChevronLeft, Plus } from 'lucide-react'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Dialog, Field, SearchCapsule, StatusChip, Avatar, Money,
  DismissibleNotice, type Moment } from './ui'
import { FormsHighlight } from '../motion/domains/forms/FormsHighlight'
import { FormsPress } from '../motion/domains/forms/FormsPress'
import { FormsLoading } from '../motion/domains/forms/FormsLoading'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { ListsHighlight } from '../motion/domains/lists/ListsHighlight'
import { ListsPress } from '../motion/domains/lists/ListsPress'
import { CardExpand } from '../motion/transitions/CardExpand'
import { StudentsEnter, StudentsPress, StudentsHighlight, StudentsSuccess, StudentsError, StudentsLoading, StudentsEmpty, StudentsExit, StudentsIdle, StudentsProgress } from '../motion/domains/students'
import { GroupsEnter, GroupsPress, GroupsHighlight, GroupsSuccess, GroupsError, GroupsLoading, GroupsEmpty, GroupsExit, GroupsIdle, GroupsProgress } from '../motion/domains/groups'
import { ExamsEnter, ExamsPress, ExamsHighlight, ExamsSuccess, ExamsError, ExamsLoading, ExamsEmpty, ExamsExit, ExamsIdle, ExamsProgress } from '../motion/domains/exams'
import { HomeworkEnter, HomeworkPress, HomeworkHighlight, HomeworkSuccess, HomeworkError, HomeworkLoading, HomeworkEmpty, HomeworkExit, HomeworkIdle, HomeworkProgress } from '../motion/domains/homework'
import { LessonsEnter, LessonsPress, LessonsHighlight, LessonsSuccess, LessonsError, LessonsLoading, LessonsEmpty, LessonsExit, LessonsIdle, LessonsProgress } from '../motion/domains/lessons'
import { FinanceEnter, FinancePress, FinanceHighlight, FinanceSuccess, FinanceError, FinanceLoading, FinanceEmpty, FinanceExit, FinanceIdle, FinanceProgress } from '../motion/domains/finance'
import { ReportsEnter, ReportsPress, ReportsHighlight, ReportsSuccess, ReportsError, ReportsLoading, ReportsEmpty, ReportsExit, ReportsIdle, ReportsProgress } from '../motion/domains/reports'
import { NotificationsEnter, NotificationsPress, NotificationsHighlight, NotificationsSuccess, NotificationsError, NotificationsLoading, NotificationsEmpty, NotificationsExit, NotificationsIdle, NotificationsProgress } from '../motion/domains/notifications'
import { WhatsAppEnter, WhatsAppPress, WhatsAppHighlight, WhatsAppSuccess, WhatsAppError, WhatsAppLoading, WhatsAppEmpty, WhatsAppExit, WhatsAppIdle, WhatsAppProgress } from '../motion/domains/whatsapp'
import { AdminEnter, AdminPress, AdminHighlight, AdminSuccess, AdminError, AdminLoading, AdminEmpty, AdminExit, AdminIdle, AdminProgress } from '../motion/domains/admin'

/** Motion domain whose 10 function moments drive this resource screen. */
export type ResourceDomain = 'students'|'groups'|'exams'|'homework'|'lessons'
  |'finance'|'reports'|'notifications'|'whatsapp'|'admin'
type MomentSet = Record<'Enter'|'Press'|'Highlight'|'Success'|'Error'
  |'Loading'|'Empty'|'Exit'|'Idle'|'Progress', Moment>
// Static per-domain table (screens chunk only): every moment below is
// rendered in its real state — Enter root, Press add/rows/chips,
// Highlight hero, Idle empty-hero/avatar, Success/Error notice,
// Exit notice dismiss, Loading/Empty/Error via States, Progress paging.
const DOMAINS: Record<ResourceDomain, MomentSet> = {
  students: { Enter: StudentsEnter, Press: StudentsPress, Highlight: StudentsHighlight, Success: StudentsSuccess, Error: StudentsError, Loading: StudentsLoading, Empty: StudentsEmpty, Exit: StudentsExit, Idle: StudentsIdle, Progress: StudentsProgress },
  groups: { Enter: GroupsEnter, Press: GroupsPress, Highlight: GroupsHighlight, Success: GroupsSuccess, Error: GroupsError, Loading: GroupsLoading, Empty: GroupsEmpty, Exit: GroupsExit, Idle: GroupsIdle, Progress: GroupsProgress },
  exams: { Enter: ExamsEnter, Press: ExamsPress, Highlight: ExamsHighlight, Success: ExamsSuccess, Error: ExamsError, Loading: ExamsLoading, Empty: ExamsEmpty, Exit: ExamsExit, Idle: ExamsIdle, Progress: ExamsProgress },
  homework: { Enter: HomeworkEnter, Press: HomeworkPress, Highlight: HomeworkHighlight, Success: HomeworkSuccess, Error: HomeworkError, Loading: HomeworkLoading, Empty: HomeworkEmpty, Exit: HomeworkExit, Idle: HomeworkIdle, Progress: HomeworkProgress },
  lessons: { Enter: LessonsEnter, Press: LessonsPress, Highlight: LessonsHighlight, Success: LessonsSuccess, Error: LessonsError, Loading: LessonsLoading, Empty: LessonsEmpty, Exit: LessonsExit, Idle: LessonsIdle, Progress: LessonsProgress },
  finance: { Enter: FinanceEnter, Press: FinancePress, Highlight: FinanceHighlight, Success: FinanceSuccess, Error: FinanceError, Loading: FinanceLoading, Empty: FinanceEmpty, Exit: FinanceExit, Idle: FinanceIdle, Progress: FinanceProgress },
  reports: { Enter: ReportsEnter, Press: ReportsPress, Highlight: ReportsHighlight, Success: ReportsSuccess, Error: ReportsError, Loading: ReportsLoading, Empty: ReportsEmpty, Exit: ReportsExit, Idle: ReportsIdle, Progress: ReportsProgress },
  notifications: { Enter: NotificationsEnter, Press: NotificationsPress, Highlight: NotificationsHighlight, Success: NotificationsSuccess, Error: NotificationsError, Loading: NotificationsLoading, Empty: NotificationsEmpty, Exit: NotificationsExit, Idle: NotificationsIdle, Progress: NotificationsProgress },
  whatsapp: { Enter: WhatsAppEnter, Press: WhatsAppPress, Highlight: WhatsAppHighlight, Success: WhatsAppSuccess, Error: WhatsAppError, Loading: WhatsAppLoading, Empty: WhatsAppEmpty, Exit: WhatsAppExit, Idle: WhatsAppIdle, Progress: WhatsAppProgress },
  admin: { Enter: AdminEnter, Press: AdminPress, Highlight: AdminHighlight, Success: AdminSuccess, Error: AdminError, Loading: AdminLoading, Empty: AdminEmpty, Exit: AdminExit, Idle: AdminIdle, Progress: AdminProgress },
}
export interface Col { key: string; label: string; kind?: 'text'|'date'|'money'|'status' }
export interface FField { key: string; label: string; type?: string; required?: boolean; options?: (string | [string, string])[] }
export interface ResourceCfg {
  domain: ResourceDomain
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
  const [formErr, setFormErr] = useState<string|null>(null)
  const [notice, setNotice] = useState<{ text: string; ok: boolean }|null>(null)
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
      setOpen(false); setForm({}); setNotice({ text: 'تمت الإضافة بنجاح', ok: true }); await reload()
    } catch (err) { setFormErr(err instanceof Error ? err.message : 'error') }
    finally { setBusy(false) }
  }
  async function remove(r: Row) {
    if (!confirm(t('delete') + '؟')) return
    try { await api(`${cfg.endpoint}/${String(r.id)}` + qs(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }), { method:'DELETE' }); setNotice({ text: 'تم الحذف', ok: true }); await reload() }
    catch (err) { setNotice({ text: err instanceof Error ? err.message : 'error', ok: false }) }
  }
  const nameOf = (r: Row) => nameOr(rawOf(r, cfg.cols[0].key), cfg.nameFallback ?? 'بدون اسم')
  const M = DOMAINS[cfg.domain]
  const isEmpty = !loading && rows.length === 0
  const hero = <HeroCard label={cfg.heroLabel} value={cfg.heroOf ? cfg.heroOf(rows, total) : String(total)}/>
  return <M.Enter>
    <PageHead title={cfg.title} sub={cfg.sub} action={cfg.canCreate && cfg.fields
      ? <M.Press className="inline-block"><button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={19} strokeWidth={2.5} aria-hidden/>{t('add')}</button></M.Press> : undefined}/>
    {isEmpty ? <M.Idle>{hero}</M.Idle> : <M.Highlight>{hero}</M.Highlight>}
    {notice && <DismissibleNotice onClose={() => setNotice(null)}
      Moment={notice.ok ? M.Success : M.Error} ExitMoment={M.Exit}>
      <span aria-hidden className="h-8 w-8 flex-none rounded-full bg-ink text-white grid place-items-center"><Check size={17} strokeWidth={2.6}/></span>{notice.text}</DismissibleNotice>}
    <div className="mb-4">
      <SearchCapsule value={q} placeholder={t('search')}
        onChange={v => { setQ(v); setPage(1) }}
        filterOpen={filtersOpen}
        onFilter={hasFilters ? () => setFiltersOpen(o => !o) : undefined}/>
      {hasFilters && filtersOpen && <M.Highlight><div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="فلاتر">
        {cfg.feeFilter && FEE_FILTERS.map(([v, label]) =>
          <M.Press key={v || 'all'} className="inline-block"><button className={`chip ${fee === v ? 'chip-on' : ''}`} aria-pressed={fee === v}
            onClick={() => { setFee(v); setPage(1) }}>{label}</button></M.Press>)}
        {cfg.statusFilter?.map(v =>
          <M.Press key={v} className="inline-block"><button className={`chip ${status === v ? 'chip-on' : ''}`} aria-pressed={status === v}
            onClick={() => { setStatus(s => s === v ? '' : v); setPage(1) }}><StatusChip value={v}/></button></M.Press>)}
      </div></M.Highlight>}
    </div>
    <States loading={loading} error={error} empty={isEmpty} reload={() => void reload()}
      moments={{ loading: M.Loading, error: M.Error, empty: M.Empty }}>
      <ListsEnter className="hidden md:block"><div className="table-wrap overflow-x-auto"><table className="w-full text-start">
        <thead><tr>{cfg.cols.map(c => <th key={c.key} className="text-start p-4">{c.label}</th>)}<th/></tr></thead>
        <tbody>{rows.map((r,i) => <tr key={String(r.id ?? i)}>
          {cfg.cols.map((c, j) => <td key={c.key} className="p-4">
            {j === 0 && cfg.avatar
              ? <span className="flex items-center gap-3 font-bold">
                  <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={40} soft/>{nameOf(r)}</span>
              : cellNode(r, c)}</td>)}
          <td className="p-4 whitespace-nowrap"><ListsPress className="inline-block"><button className="chip" onClick={() => setDetail(r)}>عرض</button></ListsPress>
          {cfg.canDelete && <M.Press className="inline-block ms-2"><button className="chip" onClick={() => void remove(r)}>{t('delete')}</button></M.Press>}</td></tr>)}</tbody>
      </table></div></ListsEnter>
      <div className="md:hidden grid grid-cols-[minmax(0,1fr)] gap-3">{rows.map((r,i) => {
        const row = <button onClick={() => setDetail(r)}
          className="row-card w-full text-start p-4 flex items-center gap-3 min-h-[72px]">
          {cfg.avatar && <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={52}/>}
          <span className="flex-1 min-w-0">
            <span className="font-extrabold block truncate">{nameOf(r)}</span>
            <span className="text-muted font-semibold text-sm flex flex-wrap items-center gap-x-1.5">
              {cfg.cols.slice(1,3)
                .filter(c => rawOf(r, c.key) !== undefined && cell(r, c) !== '—')
                .map((c, j) => <span key={c.key} className="flex items-center gap-1.5">
                  {j > 0 && <span aria-hidden>·</span>}{cellNode(r, c)}</span>)}</span>
          </span>
          {cfg.cols[3] ? cellNode(r, cfg.cols[3])
            : <span aria-hidden className="h-9 w-9 rounded-full bg-white text-ink grid place-items-center"><ChevronLeft size={19} strokeWidth={2.4}/></span>}
        </button>
        const entered = i === 0 ? <ListsHighlight className="min-w-0">{row}</ListsHighlight>
          : i < 8 ? <ListsEnter className="min-w-0">{row}</ListsEnter> : row
        return <M.Press key={String(r.id ?? i)} className="min-w-0">{entered}</M.Press>
      })}</div>
      {total > 50 && <M.Progress><div className="flex items-center gap-2 mt-4">
        <button className="btn btn-soft" disabled={page<=1} onClick={() => setPage(p=>p-1)}>السابق</button>
        <span className="font-bold text-muted">صفحة {page} من {Math.ceil(total / 50)}</span>
        <button className="btn btn-soft" disabled={page*50>=total} onClick={() => setPage(p=>p+1)}>التالي</button></div></M.Progress>}
    </States>
    <Dialog open={open} title={`${t('add')} — ${cfg.title}`} onClose={() => setOpen(false)}>
      <form onSubmit={submit}>{(cfg.fields ?? []).map((f, fi) => {
        const field = <Field label={f.label}>
        {f.options ? <select className="input" required={f.required} value={form[f.key] ?? ''} onChange={e => setForm({...form,[f.key]:e.target.value})}>
          <option value="">اختر…</option>{f.options.map(o => {
            const [value, label] = Array.isArray(o) ? o : [o, enumLabel(o) || o]
            return <option key={value} value={value}>{label}</option> })}</select>
        : <input className="input" type={f.type ?? 'text'} required={f.required} value={form[f.key] ?? ''} onChange={e => setForm({...form,[f.key]:e.target.value})}/>}
        </Field>
        // Field itself rises via FormsEnter (ui); first field highlighted.
        return fi === 0
          ? <FormsHighlight key={f.key}>{field}</FormsHighlight>
          : <div key={f.key}>{field}</div>
      })}
      {formErr && <M.Error><div role="alert" className="mb-4 alert-mono p-4 font-bold">{formErr}</div></M.Error>}
      {busy
        ? <FormsLoading><button className="btn btn-primary w-full" disabled>{t('loading')}</button></FormsLoading>
        : <FormsPress><button className="btn btn-primary w-full">{t('save')}</button></FormsPress>}</form>
    </Dialog>
    <Dialog open={!!detail} title={detail ? nameOf(detail) : ''} onClose={() => setDetail(null)}>
      {detail && <>
        {cfg.avatar && <M.Idle className="flex justify-center mb-4">
          <Avatar name={nameOf(detail)} src={detail.avatar_url ?? detail.photo_url} size={88}/></M.Idle>}
        <CardExpand><ListsEnter><dl>{Object.entries(detail).filter(([k,v]) => v !== null && v !== '' && typeof v !== 'object'
            && !['avatar_url','photo_url'].includes(k) && !k.endsWith('_id')).slice(0,24).map(([k,v]) =>
          <div key={k} className="rowline py-3 flex justify-between gap-4">
            <dt className="text-muted font-bold">{fieldLabel(k)}</dt>
            <dd className="font-bold text-end">{k.includes('status') ? <StatusChip value={v}/> : fieldValue(k, v)}</dd></div>)}</dl></ListsEnter></CardExpand>
        {cfg.canDelete && <M.Press className="mt-4"><button className="btn btn-ghost w-full"
          onClick={() => { void remove(detail); setDetail(null) }}>{t('delete')}</button></M.Press>}
      </>}
    </Dialog>
  </M.Enter>
}
