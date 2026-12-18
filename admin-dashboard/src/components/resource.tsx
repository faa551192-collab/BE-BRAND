import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { api, qs } from '../lib/api'
import { useApi } from '../lib/hooks'
import { useMediaQuery } from '../motion/hooks/useMediaQuery'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { text, date, enumLabel, fieldLabel, fieldValue, gradeLabel, hasFieldLabel, nameOr, type LabelLang } from '../lib/format'
import { Pencil, Plus } from 'lucide-react'
import { haptic, PullToRefresh, Shake, Spinner, SuccessCheck, SwipeRow } from './micro'
import type { Page, Row } from '../lib/types'
import { PageHead, HeroCard, States, Dialog, Field, SearchCapsule, StatusChip, Avatar, Money,
  DismissibleNotice, type Moment } from './ui'
import { OverflowMenu } from './menu'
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
export interface FField { key: string; label: string; type?: string; required?: boolean; options?: (string | [string, string])[]
  /** money: the owner types EGP, the API stores integer piasters. */
  kind?: 'money'; min?: string; step?: string
  /** Load select options from an org-scoped list endpoint (e.g. /groups). */
  optionsEndpoint?: string; optionLabel?: string }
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
  /** Finance only: record a manual payment from the row detail
   *  (POST /fees/{id}/payments — cash/Vodafone Cash, owner screen). */
  recordPayment?: boolean
  /** Create opens a full editor route instead of the generic dialog
   *  (exams: the MCQ builder owns questions/marks/duration). */
  createHref?: string
  /** POST target when it differs from the list endpoint
   *  (lessons list /learning-materials, create /learning-materials/link). */
  createEndpoint?: string
  /** Primary row action link (watch a lesson, take an exam). */
  rowHref?: (r: Row) => string; rowHrefLabel?: string
  /** Flatten a non-Page response into rows (reports attention lists). */
  rowsOf?: (data: unknown) => Row[]
  /** POST actions inside the detail sheet (revision generate/publish). */
  detailActions?: { label: string; path: (r: Row) => string }[]
  /** Batch C: edit an existing row (PATCH endpoint/id, same fields
   *  as create unless editFields narrows them). */
  canEdit?: boolean; editFields?: FField[]
  /** Edit opens a full editor route instead of the dialog (exams). */
  editHref?: (r: Row) => string
  /** Why this screen has no content edit (reports/notifications/
   *  finance payments) — shown in the detail sheet, never a dead
   *  button pretending to edit. */
  editNote?: string
  /** One-tap row action that is the honest 'edit' for this screen
   *  (notifications: mark read). */
  rowAction?: { label: string; doneText: string
    path: (r: Row) => string; show?: (r: Row) => boolean }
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
  monthly_fee_piasters: ['price_piasters', 'effective_price_piasters', 'fee_piasters', 'amount_piasters'],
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
const cell = (r: Row, c: Col, lang: LabelLang): string => {
  const v = rawOf(r, c.key)
  if (c.kind === 'date') return date(v)
  if (c.key === 'grade_level') return gradeLabel(v, lang)
  return text(v, lang)
}
const cellNode = (r: Row, c: Col, lang: LabelLang) => c.kind === 'status'
  ? <StatusChip value={rawOf(r, c.key)}/>
  : c.kind === 'money' ? <Money piasters={rawOf(r, c.key)}/>
  : c.key.includes('phone') || c.key === 'code' ? <bdi dir="ltr" className="bidi-isolate">{cell(r, c, lang)}</bdi>
  : <span dir="auto">{cell(r, c, lang)}</span>

export function ResourcePage({ cfg }: { cfg: ResourceCfg }) {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const { orgId } = useAuth()
  const navigate = useNavigate(); const { t, tx, lang } = useLang()
  const [q, setQ] = useState(''); const dq = useDeferredValue(q); const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false); const [detail, setDetail] = useState<Row|null>(null)
  const [editing, setEditing] = useState<Row|null>(null)
  const [editForm, setEditForm] = useState<Record<string,string>>({})
  const [editBusy, setEditBusy] = useState(false)
  const [editErr, setEditErr] = useState<string|null>(null)
  const [form, setForm] = useState<Record<string,string>>({}); const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState<string|null>(null)
  const [notice, setNotice] = useState<{ text: string; ok: boolean }|null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false); const [fee, setFee] = useState(''); const [status, setStatus] = useState('')
  const [payAmount, setPayAmount] = useState(''); const [payMethod, setPayMethod] = useState('cash')
  const [payBusy, setPayBusy] = useState(false); const [payErr, setPayErr] = useState<string|null>(null)
  const [dynOpts, setDynOpts] = useState<Record<string, [string, string][]>>({})
  const [actionBusy, setActionBusy] = useState(false)
  useEffect(() => {
    if ((!open && !editing) || !orgId) return
    let live = true
    for (const f of [...(cfg.fields ?? []), ...(cfg.editFields ?? [])]) {
      if (!f.optionsEndpoint || dynOpts[f.key]) continue
      void api<Page<Row> | Row[]>(f.optionsEndpoint + qs({ organization_id: orgId, per_page: 50 }))
        .then(d => { if (!live) return
          const items = Array.isArray(d) ? d : d.items ?? []
          setDynOpts(prev => ({ ...prev, [f.key]: items.map(r =>
            [String(r.id), text(r[f.optionLabel ?? 'name']) || String(r.id)] as [string, string]) })) })
        .catch(() => { if (live) setDynOpts(prev => ({ ...prev, [f.key]: [] })) })
    }
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, orgId])
  const hasFilters = cfg.feeFilter || (cfg.statusFilter?.length ?? 0) > 0
  const path = cfg.endpoint + qs({ ...(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }),
    ...(cfg.extraQuery ?? {}), q: dq || undefined, page, per_page: 50,
    ...(fee ? { fee_status: fee, status: fee } : {}),
    ...(status ? { status } : {}) })
  const { data, error, errorObj, loading, reload, setData } = useApi<Page<Row> | Row[]>(orgId || cfg.orgParam === false ? path : null)
  const rows = useMemo(() => {
    const all = cfg.rowsOf ? cfg.rowsOf(data)
      : Array.isArray(data) ? data : (data as Page<Row> | null)?.items ?? []
    // Client-side echo of the filter: if the backend does not know
    // fee_status yet it ignores the param, so narrow here when the
    // field is present; rows without the field are kept untouched.
    return all.filter(r => {
      if (fee && 'fee_status' in r && r.fee_status != null) return r.fee_status === fee
      if (fee && 'status' in r && r.status != null && cfg.feeFilter) return r.status === fee
      if (status && 'status' in r && r.status != null) return r.status === status
      return true
    })
  }, [data, fee, status, cfg])
  const total = cfg.rowsOf ? rows.length : Array.isArray(data) ? data.length : (data as Page<Row> | null)?.total ?? 0
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setFormErr(null)
    try {
      const body: Record<string, unknown> = {}
      for (const f of cfg.fields ?? []) {
        const v = form[f.key]?.trim()
        if (!v) continue // omit empty optionals: '' group_id/due_date 422s
        body[f.key] = f.kind === 'money' ? Math.round(Number(v) * 100)
          : f.type === 'number' ? Number(v) : v
      }
      if (cfg.orgParam !== false && orgId) body.organization_id = orgId
      const snapshot = data
      const temp = { ...body, id: `temp-${Date.now()}` } as Row
      setData(prev => Array.isArray(prev) ? [temp, ...prev]
        : prev ? { ...prev, items: [temp, ...prev.items], total: prev.total + 1 } : prev)
      try {
        await api((cfg.createEndpoint ?? cfg.endpoint) + qs(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }), { method:'POST', body })
      } catch (err) { setData(snapshot); throw err }
      setOpen(false); setForm({}); setNotice({ text: 'تمت الإضافة بنجاح', ok: true }); await reload()
    } catch (err) { setFormErr(err instanceof Error ? err.message : 'error') }
    finally { setBusy(false) }
  }
  async function remove(r: Row) {
    haptic(10)
    const label = String(r.full_name ?? r.name ?? r.title ?? '')
    if (!confirm(tx('حذف') + (label ? ` «${label}»` : '') + tx('؟ لن يمكن التراجع عن هذا الحذف بعد تأكيده.'))) return
    const snapshot = data
    setData(prev => Array.isArray(prev) ? prev.filter(x => x.id !== r.id)
      : prev ? { ...prev, items: prev.items.filter(x => x.id !== r.id), total: Math.max(0, prev.total - 1) } : prev)
    try { await api(`${cfg.endpoint}/${String(r.id)}` + qs(cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }), { method:'DELETE' }); setNotice({ text: 'تم الحذف', ok: true }); await reload() }
    catch (err) { setData(snapshot); setNotice({ text: err instanceof Error ? err.message : 'error', ok: false }) }
  }
  const editFields = cfg.editFields ?? cfg.fields ?? []
  const prefill = (r: Row, f: FField): string => {
    const v = r[f.key]
    if (v === null || v === undefined) return ''
    if (f.kind === 'money') return String(Number(v) / 100)
    if (f.type === 'date') return String(v).slice(0, 10)
    if (f.type === 'datetime-local') return String(v).slice(0, 16)
    return String(v)
  }
  function startEdit(r: Row) {
    const next: Record<string,string> = {}
    for (const f of editFields) next[f.key] = prefill(r, f)
    setEditForm(next); setEditErr(null); setDetail(null); setEditing(r)
  }
  async function submitEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    // Inline validation before any request, naming the field.
    for (const f of editFields) {
      const v = (editForm[f.key] ?? '').trim()
      if (f.required && !v) {
        setEditErr(`${tx('حقل مطلوب:')} ${tx(f.label)}`); return
      }
      if (v && (f.type === 'number' || f.kind === 'money')
          && !Number.isFinite(Number(v))) {
        setEditErr(`${tx('أدخل رقمًا صحيحًا في حقل:')} ${tx(f.label)}`); return
      }
    }
    // Only changed fields travel: locked/untouched fields are never
    // resent, and clearing an optional field sends an explicit null.
    const body: Record<string, unknown> = {}
    const optimistic: Record<string, unknown> = {}
    for (const f of editFields) {
      const v = (editForm[f.key] ?? '').trim()
      if (v === prefill(editing, f)) continue
      if (!v) { body[f.key] = null; optimistic[f.key] = null; continue }
      if (f.kind === 'money') {
        body[f.key] = Math.round(Number(v) * 100)
        optimistic[f.key] = body[f.key]
      } else if (f.type === 'number') {
        body[f.key] = Number(v); optimistic[f.key] = body[f.key]
      } else { body[f.key] = v; optimistic[f.key] = v }
    }
    if (Object.keys(body).length === 0) {
      setEditing(null)
      setNotice({ text: 'لا توجد تغييرات لحفظها', ok: true }); return
    }
    const snapshot = data
    const rowId = editing.id
    setData(prev => Array.isArray(prev)
      ? prev.map(x => x.id === rowId ? { ...x, ...optimistic } : x)
      : prev ? { ...prev, items: prev.items.map(
          x => x.id === rowId ? { ...x, ...optimistic } : x) } : prev)
    setEditBusy(true); setEditErr(null)
    try {
      await api(`${cfg.endpoint}/${String(rowId)}` + qs(
        cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }),
        { method: 'PATCH', body })
      setEditing(null)
      setNotice({ text: 'تم حفظ التعديلات', ok: true })
      await reload()
    } catch (err) {
      // Rollback: the list returns to the old value, dialog stays
      // open with the reason so the typo can be fixed in place.
      setData(snapshot)
      setEditErr(err instanceof Error ? err.message : 'error')
      setNotice({ text: 'تعذر حفظ التعديلات', ok: false })
    } finally { setEditBusy(false) }
  }
  async function rowAction(r: Row) {
    if (!cfg.rowAction) return
    const snapshot = data
    setData(prev => Array.isArray(prev)
      ? prev.map(x => x.id === r.id ? { ...x, is_read: true } : x)
      : prev ? { ...prev, items: prev.items.map(
          x => x.id === r.id ? { ...x, is_read: true } : x) } : prev)
    try {
      await api(cfg.rowAction.path(r) + qs(
        cfg.orgParam === false ? {} : { organization_id: orgId ?? undefined }),
        { method: 'PATCH' })
      setNotice({ text: cfg.rowAction.doneText, ok: true })
      setDetail(null); await reload()
    } catch (err) {
      setData(snapshot)
      setNotice({ text: err instanceof Error ? err.message : 'error', ok: false })
    }
  }
  const editButton = (r: Row, iconOnly = false) => cfg.editHref
    ? <ListsPress className="inline-block flex-none"><Link className="chip min-h-12 min-w-12 justify-center"
        aria-label={`${tx('تعديل')} ${nameOf(r)}`} to={cfg.editHref(r)}>
        <Pencil size={16} strokeWidth={1.5} aria-hidden/>{iconOnly ? null : tx('تعديل')}</Link></ListsPress>
    : cfg.canEdit
    ? <ListsPress className="inline-block flex-none"><button className="chip min-h-12 min-w-12 justify-center"
        aria-label={`${tx('تعديل')} ${nameOf(r)}`}
        onClick={() => startEdit(r)}>
        <Pencil size={16} strokeWidth={1.5} aria-hidden/>{iconOnly ? null : tx('تعديل')}</button></ListsPress>
    : null
  // F5b: destructive/secondary row actions in "..." menu; primary
  // (view/edit/rowAction) stays visible in the row.
  const rowMenu = (r: Row, withEdit = false) => {
    const items = [
      ...(withEdit && cfg.editHref
        ? [{ label: 'تعديل', onSelect: () => navigate(cfg.editHref!(r)) }]
        : withEdit && cfg.canEdit
        ? [{ label: 'تعديل', onSelect: () => startEdit(r) }] : []),
      ...(cfg.canDelete
        ? [{ label: 'حذف', danger: true, onSelect: () => void remove(r) }] : []),
    ]
    return items.length
      ? <OverflowMenu label={tx('إجراءات إضافية')} items={items}/> : null
  }
  async function recordPayment(r: Row) {
    const egp = Number(payAmount)
    if (!Number.isFinite(egp) || egp <= 0) { setPayErr(tx('أدخل مبلغًا صحيحًا أكبر من صفر')); return }
    setPayBusy(true); setPayErr(null)
    try {
      // Money is integer piasters end-to-end; the owner types EGP.
      await api(`${cfg.endpoint}/${String(r.id)}/payments` + qs({ organization_id: orgId ?? undefined }),
        { method: 'POST', body: { amount: Math.round(egp * 100), method: payMethod } })
      setDetail(null); setPayAmount(''); setNotice({ text: 'تم تسجيل الدفعة', ok: true }); await reload()
    } catch (err) { setPayErr(err instanceof Error ? err.message : 'error') }
    finally { setPayBusy(false) }
  }
  async function detailAction(_r: Row, path: string, label: string) {
    setActionBusy(true)
    try { await api(path + qs({ organization_id: orgId ?? undefined }), { method: 'POST' })
      setNotice({ text: label, ok: true }); setDetail(null); await reload() }
    catch (err) { setNotice({ text: err instanceof Error ? err.message : 'error', ok: false }) }
    finally { setActionBusy(false) }
  }
  const nameOf = (r: Row) => nameOr(rawOf(r, cfg.cols[0].key), tx(cfg.nameFallback ?? 'بدون اسم'))
  const renderFields = (fields: FField[], values: Record<string,string>,
      setValues: (v: Record<string,string>) => void) =>
    fields.map((f, fi) => {
      const field = <Field label={f.label}>
      {f.options || f.optionsEndpoint ? <select className="input min-h-12" required={f.required} value={values[f.key] ?? ''} onChange={e => setValues({...values,[f.key]:e.target.value})}>
        <option value="">{tx('اختر…')}</option>{(f.optionsEndpoint ? dynOpts[f.key] ?? [] : f.options ?? []).map(o => {
          const [value, label] = Array.isArray(o) ? o : [o, enumLabel(o, lang) || o]
          return <option key={value} value={value}>{tx(label)}</option> })}</select>
      : f.type === 'textarea'
        ? <textarea dir="auto" className="input" rows={5} required={f.required} value={values[f.key] ?? ''} onChange={e => setValues({...values,[f.key]:e.target.value})}/>
        : <input className="input" dir={f.kind === 'money' || ['number','date','datetime-local','email','tel','url','password'].includes(f.type ?? '') || /(^|_)(phone|url|code|email)($|_)/.test(f.key) ? 'ltr' : 'auto'}
            type={f.kind === 'money' ? 'number' : f.type ?? 'text'}
            inputMode={f.kind === 'money' || f.type === 'number' ? 'decimal' : undefined}
            min={f.min} step={f.step ?? (f.kind === 'money' ? '0.01' : undefined)}
            required={f.required} value={values[f.key] ?? ''} onChange={e => setValues({...values,[f.key]:e.target.value})}/>}
      </Field>
      return fi === 0
        ? <FormsHighlight key={f.key}>{field}</FormsHighlight>
        : <div key={f.key}>{field}</div>
    })
  const M = DOMAINS[cfg.domain]
  const isEmpty = !loading && rows.length === 0
  const hero = <HeroCard label={cfg.heroLabel} value={cfg.heroOf ? cfg.heroOf(rows, total) : String(total)}/>
  return <PullToRefresh onRefresh={() => void reload()}><M.Enter>
    <PageHead title={cfg.title} sub={cfg.sub} action={cfg.createHref
      ? <M.Press className="inline-block"><Link className="btn btn-primary" to={cfg.createHref}><Plus size={20} strokeWidth={1.5} aria-hidden/>{t('add')}</Link></M.Press>
      : cfg.canCreate && cfg.fields
      ? <M.Press className="inline-block"><button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={20} strokeWidth={1.5} aria-hidden/>{t('add')}</button></M.Press> : undefined}/>
    {isEmpty ? <M.Idle>{hero}</M.Idle> : <M.Highlight>{hero}</M.Highlight>}
    {notice && <DismissibleNotice onClose={() => setNotice(null)}
      Moment={notice.ok ? M.Success : M.Error} ExitMoment={M.Exit}>
      {notice.ok ? <SuccessCheck size={32}/> : null}{tx(notice.text)}</DismissibleNotice>}
    <div className="mb-4">
      <SearchCapsule value={q} placeholder={t('search')}
        onChange={v => { setQ(v); setPage(1) }}
        filterOpen={filtersOpen}
        onFilter={hasFilters ? () => setFiltersOpen(o => !o) : undefined}/>
      {hasFilters && filtersOpen && <M.Highlight><div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={tx('فلاتر')}>
        {cfg.feeFilter && FEE_FILTERS.map(([v, label]) =>
          <M.Press key={v || 'all'} className="inline-block"><button className={`chip ${fee === v ? 'chip-on' : ''}`} aria-pressed={fee === v}
            onClick={() => { setFee(v); setPage(1) }}>{tx(label)}</button></M.Press>)}
        {cfg.statusFilter?.map(v =>
          <M.Press key={v} className="inline-block"><button className={`chip ${status === v ? 'chip-on' : ''}`} aria-pressed={status === v}
            onClick={() => { setStatus(s => s === v ? '' : v); setPage(1) }}><StatusChip value={v}/></button></M.Press>)}
      </div></M.Highlight>}
    </div>
    <States loading={loading} error={errorObj ?? error} empty={isEmpty} reload={() => void reload()}
      emptyTitle={q ? 'لا نتائج مطابقة لبحثك' : undefined}
      emptyBody={q ? 'جرّب كلمة بحث مختلفة، أو امسح البحث لعرض كل العناصر.' : undefined}
      emptyCta={!q && cfg.canCreate && cfg.fields ? { label: 'إضافة أول عنصر', onClick: () => setOpen(true) } : undefined}
      moments={{ loading: M.Loading, error: M.Error, empty: M.Empty }}>
      {isDesktop && <ListsEnter className="hidden md:block"><div className="table-wrap overflow-x-auto"><table className="w-full text-start">
        <thead><tr>{cfg.cols.map(c => <th key={c.key} className="text-start p-4">{tx(c.label)}</th>)}<th/></tr></thead>
        <tbody>{rows.map((r,i) => <tr key={String(r.id ?? i)}>
          {cfg.cols.map((c, j) => <td key={c.key} className="p-4">
            {j === 0 && cfg.avatar
              ? <span className="flex items-center gap-3 font-bold">
                  <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={40} soft/>{nameOf(r)}</span>
              : cellNode(r, c, lang)}</td>)}
          <td className="p-4 whitespace-nowrap">{cfg.rowHref && <ListsPress className="inline-block me-2"><Link className="chip" to={cfg.rowHref(r)}>{tx(cfg.rowHrefLabel ?? 'فتح')}</Link></ListsPress>}<span className="me-2">{editButton(r)}</span>{cfg.rowAction && (!cfg.rowAction.show || cfg.rowAction.show(r)) && <ListsPress className="inline-block me-2"><button className="chip min-h-12" onClick={() => void rowAction(r)}>{tx(cfg.rowAction.label)}</button></ListsPress>}<ListsPress className="inline-block"><button className="chip" onClick={() => setDetail(r)}>{tx('عرض')}</button></ListsPress>
          <span className="ms-2 inline-block align-middle">{rowMenu(r)}</span></td></tr>)}</tbody>
      </table></div></ListsEnter>}
      <VirtualMobileRows rows={rows} renderRow={(r,i) => {
        const row = <div className="row-card w-full p-2 ps-4 flex items-center gap-2 min-h-[72px]">
          <button onClick={() => setDetail(r)}
          className="flex-1 min-w-0 text-start flex items-center gap-3 min-h-12">
          {cfg.avatar && <Avatar name={nameOf(r)} src={r.avatar_url ?? r.photo_url} size={52}/>}
          <span className="flex-1 min-w-0">
            <span dir="auto" className="font-extrabold block truncate">{nameOf(r)}</span>
            <span className="text-muted font-semibold text-sm flex flex-wrap items-center gap-x-1.5">
              {cfg.cols.slice(1, cfg.cols[3]?.kind === 'status' ? 4 : 3)
                .filter(c => rawOf(r, c.key) !== undefined && cell(r, c, lang) !== '')
                .map((c, j) => <span key={c.key} className="flex items-center gap-1.5">
                  {j > 0 && <span aria-hidden>·</span>}{cellNode(r, c, lang)}</span>)}</span>
          </span>
          {cfg.cols[3] && cfg.cols[3].kind !== 'status' ? cellNode(r, cfg.cols[3], lang) : null}
          </button>
          {editButton(r, true)}
          {cfg.rowAction && (!cfg.rowAction.show || cfg.rowAction.show(r)) &&
            <button className="chip min-h-12 flex-none" onClick={() => void rowAction(r)}>{tx(cfg.rowAction.label)}</button>}
          {rowMenu(r)}
        </div>
        const entered = i === 0 ? <ListsHighlight className="min-w-0">{row}</ListsHighlight>
          : i < 8 ? <ListsEnter className="min-w-0">{row}</ListsEnter> : row
        return <M.Press className="min-w-0"><SwipeRow actionLabel="عرض" onAction={() => setDetail(r)}>{entered}</SwipeRow></M.Press>
      }}/>
      {total > 50 && <M.Progress><div className="flex items-center gap-2 mt-4">
        <button className="btn btn-soft" disabled={page<=1} onClick={() => setPage(p=>p-1)}>{tx('السابق')}</button>
        <span className="font-bold text-muted">{tx('صفحة')} {page} {tx('من')} {Math.ceil(total / 50)}</span>
        <button className="btn btn-soft" disabled={page*50>=total} onClick={() => setPage(p=>p+1)}>{tx('التالي')}</button></div></M.Progress>}
    </States>
    <Dialog open={open} title={`${t('add')} — ${tx(cfg.title)}`} onClose={() => setOpen(false)}>
      <form onSubmit={submit} noValidate>
        {renderFields(cfg.fields ?? [], form, setForm)}
      {formErr && <M.Error><Shake signal={formErr}><div role="alert" className="mb-4 alert-mono p-4 font-bold">{formErr}</div></Shake></M.Error>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost flex-none min-h-12"
          onClick={() => setOpen(false)}>{t('cancel')}</button>
        {busy
          ? <FormsLoading className="flex-1"><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{t('loading')}</button></FormsLoading>
          : <FormsPress className="flex-1"><button className="btn btn-primary w-full min-h-12">{t('save')}</button></FormsPress>}
      </div></form>
    </Dialog>
    <Dialog open={!!editing}
      title={editing ? `${tx('تعديل')} — ${nameOf(editing)}` : ''}
      onClose={() => { if (!editBusy) setEditing(null) }}>
      <form onSubmit={submitEdit} noValidate>
        {renderFields(editFields, editForm, setEditForm)}
      {editErr && <M.Error><Shake signal={editErr}><div role="alert" className="mb-4 alert-mono p-4 font-bold">{editErr}</div></Shake></M.Error>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost flex-none min-h-12" disabled={editBusy}
          onClick={() => setEditing(null)}>{t('cancel')}</button>
        {editBusy
          ? <FormsLoading className="flex-1"><button className="btn btn-primary w-full" disabled aria-busy="true"><Spinner/>{t('loading')}</button></FormsLoading>
          : <FormsPress className="flex-1"><button className="btn btn-primary w-full min-h-12">{tx('حفظ التعديلات')}</button></FormsPress>}
      </div></form>
    </Dialog>
    <Dialog open={!!detail} title={detail ? nameOf(detail) : ''} onClose={() => setDetail(null)}>
      {detail && <>
        {cfg.avatar && <M.Idle className="flex justify-center mb-4">
          <Avatar name={nameOf(detail)} src={detail.avatar_url ?? detail.photo_url} size={88}/></M.Idle>}
        <CardExpand><ListsEnter><dl>{(() => {
          // Labelled, non-empty, de-duplicated rows only: no raw id /
          // UUID, no repeated generic label, no blank value row.
          const seen = new Set<string>()
          return Object.entries(detail).filter(([k, v]) => {
            if (v === null || v === '' || typeof v === 'object') return false
            if (k === 'id' || k.endsWith('_id') || ['avatar_url', 'photo_url'].includes(k)) return false
            if (!hasFieldLabel(k)) return false
            const label = fieldLabel(k, lang)
            if (seen.has(label)) return false
            if (!k.includes('status') && fieldValue(k, v, lang) === '') return false
            seen.add(label)
            return true
          }).slice(0, 24).map(([k, v]) =>
            <div key={k} className="rowline py-3 flex justify-between gap-4">
              <dt className="text-muted font-bold">{fieldLabel(k, lang)}</dt>
              <dd dir="auto" className="font-bold text-end">{k.includes('status') ? <StatusChip value={v}/> : fieldValue(k, v, lang)}</dd></div>)
        })()}</dl></ListsEnter></CardExpand>
        {cfg.editNote && <p role="note" className="soft-card p-4 mt-4 font-bold">{tx(cfg.editNote)}</p>}
        {(cfg.canEdit || cfg.editHref) && <M.Press className="mt-4 block">{cfg.editHref
          ? <Link className="btn btn-soft w-full min-h-12" to={cfg.editHref(detail)}><Pencil size={16} strokeWidth={1.5} aria-hidden/>{tx('تعديل')}</Link>
          : <button className="btn btn-soft w-full min-h-12" onClick={() => startEdit(detail)}><Pencil size={16} strokeWidth={1.5} aria-hidden/>{tx('تعديل')}</button>}</M.Press>}
        {cfg.rowAction && (!cfg.rowAction.show || cfg.rowAction.show(detail)) &&
          <M.Press className="mt-3 block"><button className="btn btn-soft w-full min-h-12"
            onClick={() => void rowAction(detail)}>{tx(cfg.rowAction.label)}</button></M.Press>}
        {cfg.rowHref && <M.Press className="mt-4 block"><Link className="btn btn-primary w-full" to={cfg.rowHref(detail)}>{tx(cfg.rowHrefLabel ?? 'فتح')}</Link></M.Press>}
        {cfg.detailActions?.map(a =>
          <M.Press key={a.label} className="mt-3 block"><button className="btn btn-soft w-full" disabled={actionBusy}
            onClick={() => void detailAction(detail, a.path(detail), a.label)}>{tx(a.label)}</button></M.Press>)}
        {cfg.recordPayment && <form className="mt-4" onSubmit={e => { e.preventDefault(); void recordPayment(detail) }}>
          <Field label="المبلغ بالجنيه">
            <input dir="ltr" className="input" type="number" inputMode="decimal" min="0" step="0.01" required
              value={payAmount} onChange={e => setPayAmount(e.target.value)}/></Field>
          <Field label="طريقة الدفع">
            <select className="input" value={payMethod} onChange={e => setPayMethod(e.target.value)}>
              {['cash', 'vodafone_cash', 'transfer', 'other'].map(m =>
                <option key={m} value={m}>{enumLabel(m, lang)}</option>)}
            </select></Field>
          {payErr && <Shake signal={payErr}><div role="alert" className="mb-4 alert-mono p-4 font-bold">{payErr}</div></Shake>}
          <M.Press><button className="btn btn-primary w-full" disabled={payBusy}>
            {payBusy ? <><Spinner/>{t('loading')}</> : tx('تسجيل دفعة')}</button></M.Press>
        </form>}
        {cfg.canDelete && <M.Press className="mt-4"><button className="btn btn-ghost w-full"
          onClick={() => { void remove(detail); setDetail(null) }}>{t('delete')}</button></M.Press>}
      </>}
    </Dialog>
  </M.Enter></PullToRefresh>
}

const VirtualRow = memo(function VirtualRow({ children }: { children: React.ReactNode }) {
  return <div className="pb-3">{children}</div>
})
export function VirtualMobileRows({ rows, renderRow }: {
  rows: Row[]; renderRow: (r: Row, i: number) => React.ReactNode }) {
  const parentRef = useRef<HTMLDivElement>(null)
  const virtual = rows.length > 50
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current,
    estimateSize: () => 84, overscan: 6, enabled: virtual })
  if (!virtual) return <div className="md:hidden grid grid-cols-[minmax(0,1fr)] gap-3">
    {rows.map((r, i) => <div key={String(r.id ?? i)}>{renderRow(r, i)}</div>)}</div>
  return <div ref={parentRef} className="md:hidden virtual-scroll" data-virtualized="true">
    <div style={{ height: v.getTotalSize(), position: 'relative' }}>
      {v.getVirtualItems().map(item => <div key={item.key} data-index={item.index}
        style={{ position: 'absolute', top: 0, insetInline: 0, transform: `translateY(${item.start}px)` }}>
        <VirtualRow>{renderRow(rows[item.index], item.index)}</VirtualRow></div>)}
    </div></div>
}
