// Batch F Wave 2c trust screens (owner-only): W2.11 audit log and
// W2.12 collection history + receipts + arrears. Amounts render only
// here (route guard is ORGANIZATION_OWNER) and the backend redacts
// them for every other role regardless.
import { useMemo, useState } from 'react'
import { Download, FileText, History, ReceiptText, ScrollText } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { useApi } from '../lib/hooks'
import { api, qs } from '../lib/api'
import { date as fmtDate, dateTime, enumLabel, money, nameOr, roleLabel, } from '../lib/format'
import { Dialog, HeroCard, IconBadge, Money, PageHead, States, StatusChip } from '../components/ui'
import { downloadReceiptPdf } from '../lib/receiptPdf'

type Row = Record<string, unknown>
const arr = (d: unknown): Row[] =>
  Array.isArray((d as Row)?.items) ? (d as Row).items as Row[] : []

const ACTION_LABELS: Record<string, [string, string]> = {
  'fees.created': ['إنشاء فاتورة', 'Invoice created'],
  'fees.updated': ['تعديل فاتورة', 'Invoice edited'],
  'fees.waived': ['إعفاء من رسوم', 'Fee waived'],
  'payments.recorded': ['تسجيل دفعة', 'Payment recorded'],
  'payments.reversed': ['عكس دفعة', 'Payment reversed'],
  'student.created': ['إضافة طالب', 'Student added'],
  'student.updated': ['تعديل بيانات طالب', 'Student edited'],
  'student.deleted': ['حذف طالب', 'Student deleted'],
  'group.created': ['إنشاء مجموعة', 'Group created'],
  'group.updated': ['تعديل مجموعة', 'Group edited'],
  'org.member_added': ['إضافة عضو', 'Member added'],
  'org.member_removed': ['إزالة عضو', 'Member removed'],
  'org.member_role_changed': ['تغيير دور عضو', 'Member role changed'],
  'org.member_job_changed': ['تغيير مهمة مساعد', 'Assistant job changed'],
  'exams.created': ['إنشاء امتحان', 'Exam created'],
  'exams.updated': ['تعديل امتحان', 'Exam edited'],
  'attendance.recorded': ['تسجيل حضور', 'Attendance recorded'],
}
export const actionLabel = (a: unknown, lang: 'ar' | 'en'): string => {
  const hit = ACTION_LABELS[String(a)]
  if (hit) return hit[lang === 'en' ? 1 : 0]
  // Unknown action code: humanize the tail, never show the raw code.
  const tail = String(a).split('.').pop() ?? ''
  return enumLabel(tail, lang) || (lang === 'en' ? 'Operation' : 'عملية')
}

/** Before/after line for an audit row, money through the formatter. */
export function auditChange(row: Row, lang: 'ar' | 'en'): string {
  const d = (row.details ?? {}) as Row
  const pairs: string[] = []
  const moneyPair = (oldK: string, newK: string, label: [string, string]) => {
    if (typeof d[oldK] === 'number' && typeof d[newK] === 'number'
      && d[oldK] !== d[newK])
      pairs.push(`${label[lang === 'en' ? 1 : 0]}: ${money(d[oldK], lang)} ← ${money(d[newK], lang)}`)
  }
  moneyPair('old_amount', 'new_amount', ['المبلغ', 'Amount'])
  if (typeof d.amount === 'number' && !pairs.length)
    pairs.push(`${lang === 'en' ? 'Amount' : 'المبلغ'}: ${money(d.amount, lang)}`)
  if (typeof d.old_role === 'string' && typeof d.new_role === 'string')
    pairs.push(`${roleLabel(d.old_role, lang)} ← ${roleLabel(d.new_role, lang)}`)
  else if (typeof d.role === 'string')
    pairs.push(roleLabel(d.role, lang))
  if (typeof d.method === 'string' && d.method)
    pairs.push(enumLabel(d.method, lang))
  return pairs.join(' · ')
}

function FilterSelect({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void
  options: [string, string][]
}) {
  const { tx } = useLang()
  return <label className="block min-w-0 flex-1">
    <span className="field-label truncate">{tx(label)}</span>
    <select dir="auto" className="input min-w-0" value={value}
      onChange={e => onChange(e.target.value)}>
      {options.map(([v, l]) => <option key={v} value={v}>{tx(l)}</option>)}
    </select></label>
}
function FilterDate({ label, value, onChange }: {
  label: string; value: string; onChange: (v: string) => void
}) {
  const { tx } = useLang()
  return <label className="block min-w-0 flex-1">
    <span className="field-label truncate">{tx(label)}</span>
    <input dir="ltr" type="date" className="input min-w-0" value={value}
      onChange={e => onChange(e.target.value)}/></label>
}

export function AuditLogs() {
  const { orgId } = useAuth(); const { lang, tx } = useLang()
  const [entity, setEntity] = useState('')
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [actor, setActor] = useState('')
  const path = orgId ? `/audit-logs${qs({
    organization_id: orgId, per_page: 50,
    target_type: entity || undefined,
    actor_user_id: actor || undefined,
    date_from: from || undefined, date_to: to || undefined })}` : null
  const { data, loading, errorObj, reload } = useApi<Row>(path)
  const rows = arr(data)
  const actors = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rows)
      if (r.actor_user_id && r.actor_name)
        m.set(String(r.actor_user_id), String(r.actor_name))
    return [...m.entries()]
  }, [rows])
  return <div>
    <PageHead title="سجل العمليات"
      sub="من فعل ماذا ومتى، مع القيمة قبل التعديل وبعده"/>
    <div className="soft-card p-4 mb-4 grid gap-3">
      <div className="grid grid-cols-2 gap-3">
        <FilterSelect label="نوع السجل" value={entity} onChange={setEntity}
          options={[['', 'كل السجلات'], ['fee', 'الفواتير'],
            ['payment', 'الدفعات'], ['student', 'الطلاب'],
            ['user', 'الأعضاء'], ['group', 'المجموعات'],
            ['exam', 'الامتحانات']]}/>
        <FilterSelect label="من قام بالعملية" value={actor}
          onChange={setActor}
          options={[['', 'كل الفريق'],
            ...actors.map(([id, n]) => [id, n] as [string, string])]}/>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FilterDate label="من تاريخ" value={from} onChange={setFrom}/>
        <FilterDate label="إلى تاريخ" value={to} onChange={setTo}/>
      </div>
    </div>
    <States loading={loading} error={errorObj} reload={reload}
      empty={!loading && rows.length === 0} emptyIcon={ScrollText}
      emptyTitle="لا عمليات مسجلة بعد"
      emptyBody="ستظهر هنا كل عملية مهمة: تعديل فاتورة، تسجيل دفعة، تعديل بيانات طالب أو دور عضو.">
      <div className="grid gap-3">
        {rows.map(r => {
          const change = auditChange(r, lang)
          return <article key={String(r.id)} className="row-card p-4 flex gap-3">
            <IconBadge icon={History}/>
            <div className="min-w-0 flex-1">
              <p dir="auto" className="font-extrabold">
                {actionLabel(r.action, lang)}</p>
              <p dir="auto" className="text-muted text-sm font-semibold">
                {nameOr(r.actor_name, tx('النظام'))} · {dateTime(r.created_at, lang)}</p>
              {change && <p dir="auto" className="mt-1 font-bold">{change}</p>}
            </div>
          </article>
        })}
      </div>
    </States>
  </div>
}

interface ReceiptState { payment: Row; receipt: Row }

export function Collection() {
  const { orgId } = useAuth(); const { lang, tx } = useLang()
  const [tab, setTab] = useState<'history' | 'arrears'>('history')
  const [method, setMethod] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [group, setGroup] = useState('')
  const [receipt, setReceipt] = useState<ReceiptState | null>(null)
  const [busy, setBusy] = useState(false)
  const groups = useApi<Row>(orgId
    ? `/groups${qs({ organization_id: orgId, per_page: 50 })}` : null)
  const history = useApi<Row>(orgId
    ? `/finance/collection-history${qs({
        organization_id: orgId, per_page: 50,
        method: method || undefined, status: status || undefined,
        group_id: group || undefined,
        date_from: from || undefined, date_to: to || undefined })}`
    : null)
  const arrears = useApi<Row>(orgId && tab === 'arrears'
    ? `/finance/arrears${qs({
        organization_id: orgId, per_page: 50, sort: 'amount' })}`
    : null)
  const openReceipt = async (payment: Row) => {
    if (!orgId) return
    setBusy(true)
    try {
      const r = await api<Row>(
        `/fees/${String(payment.fee_id)}/receipt${qs({ organization_id: orgId })}`)
      setReceipt({ payment, receipt: r })
    } finally { setBusy(false) }
  }
  const receiptNumber = receipt
    ? String(receipt.payment.id).slice(0, 8).toUpperCase() : ''
  const download = async () => {
    if (!receipt) return
    const fee = (receipt.receipt.fee ?? {}) as Row
    await downloadReceiptPdf({
      orgName: nameOr(receipt.receipt.organization_name, 'BE BRAND'),
      receiptNumber,
      studentName: nameOr(receipt.receipt.student_name, tx('طالب')),
      amountLabel: money(receipt.payment.amount, lang)
        .replace(/[\u2066\u2069]/g, ''),
      dateLabel: fmtDate(receipt.payment.received_at)
        .replace(/[\u2066\u2069]/g, ''),
      methodLabel: enumLabel(receipt.payment.method, lang),
      remainingLabel: money(fee.balance, lang)
        .replace(/[\u2066\u2069]/g, ''),
      lang,
    })
  }
  const hRows = arr(history.data); const aRows = arr(arrears.data)
  return <div>
    <PageHead title="سجل التحصيل"
      sub="كل دفعة مسجلة وإيصالها، وقائمة المتأخرين عن السداد"/>
    <HeroCard label="إجمالي المُحصَّل"
      value={money(history.data?.total_collected, lang)
        .replace(/[\u2066\u2069]/g, '')}
      badge={tx('للمالك فقط')}/>
    <div className="flex gap-2 mb-4" role="group" aria-label={tx('سجل التحصيل')}>
      {([['history', 'الدفعات'], ['arrears', 'المتأخرات']] as const)
        .map(([v, l]) => <button key={v} type="button"
          aria-pressed={tab === v}
          className={`chip ${tab === v ? 'chip-on' : ''}`}
          onClick={() => setTab(v)}>{tx(l)}</button>)}
    </div>
    {tab === 'history' ? <>
      <div className="soft-card p-4 mb-4 grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSelect label="المجموعة" value={group} onChange={setGroup}
            options={[['', 'كل المجموعات'],
              ...arr(groups.data).map(g =>
                [String(g.id), nameOr(g.name, tx('مجموعة'))] as [string, string])]}/>
          <FilterSelect label="طريقة الدفع" value={method}
            onChange={setMethod}
            options={[['', 'كل الطرق'], ['cash', 'نقدًا'],
              ['vodafone_cash', 'فودافون كاش'], ['instapay', 'InstaPay'],
              ['transfer', 'تحويل']]}/>
        </div>
        <FilterSelect label="الحالة" value={status} onChange={setStatus}
          options={[['', 'كل الحالات'], ['recorded', 'دفعة مسجلة'],
            ['reversed', 'دفعة معكوسة'], ['waiver', 'إعفاء']]}/>
        <div className="grid grid-cols-2 gap-3">
          <FilterDate label="من تاريخ" value={from} onChange={setFrom}/>
          <FilterDate label="إلى تاريخ" value={to} onChange={setTo}/>
        </div>
      </div>
      <States loading={history.loading} error={history.errorObj}
        reload={history.reload}
        empty={!history.loading && hRows.length === 0}
        emptyIcon={ReceiptText}
        emptyTitle="لا دفعات مسجلة بعد"
        emptyBody="عند تسجيل أول دفعة من شاشة المالية ستظهر هنا مع إيصالها القابل للتنزيل.">
        <div className="grid gap-3">
          {hRows.map(p => <article key={String(p.id)}
            className="row-card p-4 flex items-center gap-3 min-w-0 overflow-hidden">
            <div className="min-w-0 flex-1">
              <p dir="auto" className="font-extrabold truncate">
                {nameOr(p.student_name, tx('طالب'))}</p>
              <p dir="auto" className="text-muted text-sm font-semibold">
                {enumLabel(p.method, lang)} · {fmtDate(p.received_at)}</p>
            </div>
            <Money piasters={p.amount} className="font-extrabold"/>
            <button type="button" className="btn btn-soft min-h-12 !px-4 flex-none"
              disabled={busy} onClick={() => void openReceipt(p)}>
              {tx('الإيصال')}</button>
          </article>)}
        </div>
      </States>
    </> : <States loading={arrears.loading} error={arrears.errorObj}
        reload={arrears.reload}
        empty={!arrears.loading && aRows.length === 0}
        emptyIcon={FileText}
        emptyTitle="لا متأخرات"
        emptyBody="كل الفواتير مسددة أو لم يحن موعدها بعد. ستظهر هنا أي فاتورة يتبقى منها مبلغ.">
        <div className="grid gap-3">
          {aRows.map(f => <article key={String(f.fee_id)}
            className="row-card p-4 flex items-center gap-3 min-w-0 overflow-hidden">
            <IconBadge icon={FileText}/>
            <div className="min-w-0 flex-1">
              <p dir="auto" className="font-extrabold truncate">
                {nameOr(f.student_name, tx('طالب'))}</p>
              {f.due_date ? <p dir="auto" className="text-muted text-sm font-semibold">
                {tx('الاستحقاق')} {fmtDate(f.due_date)}</p> : null}
            </div>
            <div className="text-end">
              <Money piasters={f.balance} className="font-extrabold block"/>
              <StatusChip value={f.status}/>
            </div>
          </article>)}
        </div>
      </States>}
    <Dialog open={!!receipt} title="إيصال دفع"
      onClose={() => setReceipt(null)}>
      {receipt && <div className="grid gap-3" data-testid="receipt">
        <p dir="auto" className="font-extrabold text-lg">
          {nameOr(receipt.receipt.organization_name, 'BE BRAND')}</p>
        {([
          ['رقم الإيصال', receiptNumber],
          ['الطالب', nameOr(receipt.receipt.student_name, tx('طالب'))],
          ['التاريخ', fmtDate(receipt.payment.received_at)],
          ['طريقة الدفع', enumLabel(receipt.payment.method, lang)],
        ] as [string, string][]).map(([l, v]) =>
          <p key={l} dir="auto" className="flex justify-between gap-3">
            <span className="text-muted font-semibold">{tx(l)}</span>
            <bdi className="font-bold">{v}</bdi></p>)}
        <p dir="auto" className="flex justify-between gap-3">
          <span className="text-muted font-semibold">{tx('المبلغ المدفوع')}</span>
          <Money piasters={receipt.payment.amount} className="font-extrabold"/>
        </p>
        <button type="button" className="btn btn-primary min-h-12 w-full"
          onClick={() => void download()}>
          <Download size={20} strokeWidth={1.5} aria-hidden/>
          {tx('تنزيل الإيصال PDF')}</button>
      </div>}
    </Dialog>
  </div>
}
