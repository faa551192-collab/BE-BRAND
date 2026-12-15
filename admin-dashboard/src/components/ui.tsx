import { useEffect, useState, type ReactNode } from 'react'
import { useLang } from '../lib/i18n'
import { API_URL } from '../lib/api'
import { m, useReducedMotion } from 'motion/react'
import { HeroMark, SPRING, kindForPath } from './motion'
import { AlertCircle, CircleUserRound, Inbox, Search, SlidersHorizontal, X } from 'lucide-react'
import { enumLabel } from '../lib/format'

/** Bidi-safe amount: isolated LTR run, Arabic unit label. */
export function Money({ piasters, className }: { piasters: unknown; className?: string }) {
  if (typeof piasters !== 'number' || !Number.isFinite(piasters))
    return <span className={className}>—</span>
  const amount = (piasters / 100).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 })
  return <span className={`bidi-isolate inline-flex items-baseline gap-1 ${className ?? ''}`}>
    <span dir="ltr" className="bidi-isolate">{amount}</span><span>ج.م</span></span>
}
/** Bidi-safe inline run (phone, code, number) inside Arabic text. */
export function Bidi({ children, className }: { children: ReactNode; className?: string }) {
  return <span dir="ltr" className={`bidi-isolate ${className ?? ''}`}>{children}</span>
}

export function Title({ children }: { children: string }) {
  const words = children.split(' ')
  const last = words.pop()
  return <h1 className="text-4xl font-extrabold leading-tight">{words.join(' ')}{' '}
    <span className="bg-ink text-white rounded-2xl px-3 py-0.5 inline-block -rotate-1">{last}</span></h1>
}
export function PageHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return <header className="mb-5">
    <div className="text-xs font-bold tracking-widest text-faint mb-2">BE•BRAND</div>
    <div className="flex items-start justify-between gap-3">
      <div><Title>{title}</Title>{sub && <p className="text-muted mt-2 font-semibold">{sub}</p>}</div>
      {action}
    </div></header>
}
/** The large rounded royal-blue gradient hero card — one per screen. */
export function HeroCard({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
  const reduce = useReducedMotion()
  return <m.section className="hero-card p-6 mb-5 min-h-[190px]"
    initial={reduce ? false : { opacity: 0, y: 48, scale: .97 }}
    animate={{ opacity: 1, y: 0, scale: 1 }} transition={SPRING}>
    <div className="relative flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="text-white/60 font-semibold">{label}</div>
        <div className={`${value.length >= 11 ? 'text-[1.7rem] leading-snug' : 'text-5xl'} font-extrabold my-2 break-words`}><bdi>{value}</bdi></div>
      </div>
      <HeroMark kind={kindForPath(pathname)}/>
    </div>
    {children && <div className="relative hero-divider pt-4 mt-4 text-white/85 font-semibold">{children}</div>}
  </m.section>
}
/** Blue dial ring: royal arc on a white disc (pops on the hero), spring-drawn. */
export function Ring({ pct }: { pct: number }) {
  const reduce = useReducedMotion()
  const c = 2 * Math.PI * 34
  const clamped = Math.min(100, Math.max(0, pct))
  return <svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label={`${pct}%`}>
    <circle cx="42" cy="42" r="40" fill="#ffffff"/>
    <circle cx="42" cy="42" r="34" fill="none" stroke="#eaf2fe" strokeWidth="9"/>
    <m.circle cx="42" cy="42" r="34" fill="none" stroke="#1d6ff2" strokeWidth="9" strokeLinecap="round"
      strokeDasharray={c} transform="rotate(-90 42 42)"
      initial={{ strokeDashoffset: reduce ? c - c * clamped / 100 : c }}
      animate={{ strokeDashoffset: c - c * clamped / 100 }}
      transition={reduce ? { duration: 0 } : { ...SPRING, delay: .35 }}/>
    <text x="42" y="48" textAnchor="middle" fill="#10233f" fontWeight="800">{pct}%</text></svg>
}

/* ---- status: Arabic label + blue tone by fill depth ---- */
type Tone = 'solid' | 'light' | 'outline' | 'dashed' | 'faint'
const STATUS: Record<string, [string, Tone]> = {
  present: ['حاضر', 'solid'], absent: ['غائب', 'dashed'], late: ['متأخر', 'outline'],
  paid: ['مدفوع', 'solid'], partial: ['جزئي', 'light'], overdue: ['متأخر السداد', 'dashed'],
  unpaid: ['غير مدفوع', 'outline'], waived: ['معفي', 'faint'], none: ['بدون رسوم', 'faint'],
  active: ['نشط', 'solid'], trial: ['تجريبي', 'light'], pending: ['قيد المراجعة', 'light'],
  approved: ['مقبول', 'solid'], rejected: ['مرفوض', 'dashed'],
  submitted: ['تم التسليم', 'solid'], missing: ['لم يسلّم', 'dashed'],
  open: ['مفتوح', 'light'], closed: ['مغلق', 'faint'], draft: ['مسودة', 'light'],
  published: ['منشور', 'solid'], connected: ['متصل', 'solid'], disconnected: ['غير متصل', 'faint'],
  ok: ['سليم', 'solid'], expired: ['منتهي', 'dashed'], cancelled: ['ملغي', 'faint'],
  true: ['نعم', 'light'], false: ['لا', 'faint'],
  inactive: ['غير نشط', 'faint'], trialing: ['تجريبي', 'light'],
  suspended: ['موقوف', 'dashed'], archived: ['مؤرشف', 'faint'],
  payment: ['دفع مصروفات', 'light'], session: ['حصة', 'light'],
  exam: ['امتحان', 'light'], homework: ['واجب', 'light'], fee: ['رسوم', 'light'],
}
export function statusMeta(v: unknown): { label: string; tone: Tone } | null {
  if (v === null || v === undefined || v === '') return null
  const key = String(v).toLowerCase()
  const hit = STATUS[key]
  // Unknown codes get their Arabic enum label, never the raw code.
  return hit ? { label: hit[0], tone: hit[1] } : { label: enumLabel(v) || 'غير محدد', tone: 'light' }
}
export function StatusChip({ value }: { value: unknown }) {
  const m = statusMeta(value)
  if (!m) return <span className="status status-faint">غير محدد</span>
  return <span className={`status status-${m.tone}`}>{m.label}</span>
}

/** Avatar: photo/avatar_url if the backend gives one, else blue initials. */
export function Avatar({ name, src, size = 48, soft }: {
  name?: string | null; src?: unknown; size?: number; soft?: boolean }) {
  const [broken, setBroken] = useState(false)
  const url = typeof src === 'string' && src ? (src.startsWith('http') ? src : `${API_URL}${src.startsWith('/') ? '' : '/'}${src}`) : null
  const clean = (name ?? '').trim()
  const initials = clean && clean !== '—'
    ? clean.split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('') : ''
  return <span className={`avatar ${soft ? 'avatar-soft' : ''}`} aria-hidden
    style={{ width: size, height: size, fontSize: Math.round(size * .36) }}>
    {url && !broken ? <img src={url} alt="" onError={() => setBroken(true)}/>
      : initials || <CircleUserRound size={Math.round(size * .62)} strokeWidth={2} aria-hidden/>}
  </span>
}

/** Capsule search with the royal filter circle on its end. */
export function SearchCapsule({ value, onChange, placeholder, filterOpen, onFilter, filterLabel }: {
  value: string; onChange: (v: string) => void; placeholder: string
  filterOpen?: boolean; onFilter?: () => void; filterLabel?: string }) {
  return <div className="search-capsule">
    <Search aria-hidden size={21} strokeWidth={2.4} className="ms-3 shrink-0 text-faint"/>
    <input value={value} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} aria-label={placeholder} type="search"/>
    {value && <button type="button" aria-label="مسح البحث"
      className="chip !min-h-9 !px-3" onClick={() => onChange('')}><X size={16} strokeWidth={2.4} aria-hidden/></button>}
    {onFilter && <button type="button" className="filter-circle" aria-expanded={!!filterOpen}
      aria-label={filterLabel ?? 'فلاتر'} onClick={onFilter}><SlidersHorizontal size={20} strokeWidth={2.3} aria-hidden/></button>}
  </div>
}

/** Day strip — selected day is a royal capsule, dot = has events. */
export function DayStrip({ days, selected, onSelect, marked }: {
  days: Date[]; selected: string; onSelect: (iso: string) => void; marked?: Set<string> }) {
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  return <div className="day-strip" role="tablist" aria-label="أيام">
    {days.map(d => {
      const key = iso(d); const on = key === selected
      return <button key={key} role="tab" aria-selected={on}
        className={`day ${on ? 'day-on' : ''}`} onClick={() => onSelect(key)}>
        <span className="text-xs">{d.toLocaleDateString('ar-EG', { weekday: 'short' })}</span>
        <span className="text-xl font-extrabold leading-none">{d.getDate()}</span>
        {marked?.has(key) ? <span className="dot" aria-hidden/> : <span className="dot opacity-0" aria-hidden/>}
      </button>
    })}
  </div>
}

export interface TimelineEntry { id: string; title: string; sub?: string; when?: string; strong?: boolean }
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length) return null
  return <div className="timeline grid gap-4">
    {entries.map(e => <div key={e.id} className="timeline-item">
      <span className={`timeline-dot ${e.strong ? '' : 'timeline-dot-soft'}`} aria-hidden/>
      <div className="font-extrabold">{e.title}</div>
      {e.sub && <div className="text-muted font-semibold text-sm">{e.sub}</div>}
      {e.when && <div className="text-faint text-sm font-semibold">{e.when}</div>}
    </div>)}
  </div>
}

export function States({ loading, error, empty, reload, children }: {
  loading: boolean; error: string | null; empty?: boolean; reload: () => void; children: ReactNode }) {
  const { t } = useLang()
  if (loading) return <PageSkeleton label={t('loading')}/>
  if (error) return <div role="alert" className="alert-mono p-6 text-center">
    <div aria-hidden className="mx-auto mb-3 h-12 w-12 rounded-full bg-ink text-white grid place-items-center"><AlertCircle size={26} strokeWidth={2.3}/></div>
    <p className="font-bold mb-3">{error}</p>
    <button className="btn btn-primary" onClick={reload}>{t('retry')}</button></div>
  if (empty) return <div className="soft-card p-10 text-center">
    <div aria-hidden className="mx-auto mb-3 h-14 w-14 rounded-full bg-soft text-ink grid place-items-center"><Inbox size={28} strokeWidth={2.1}/></div>
    <p className="font-bold">{t('empty')}</p></div>
  return <>{children}</>
}

export function Dialog({ open, title, onClose, children }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!open) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [open, onClose])
  if (!open) return null
  return <div className="fixed inset-0 z-50 bg-navy/50 flex items-end sm:items-center justify-center"
    role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
    <m.div onClick={e => e.stopPropagation()}
      initial={reduce ? false : { opacity: 0, y: 80, scale: .97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }} transition={SPRING}
      className="bg-white w-full max-w-lg max-h-[92dvh] overflow-auto rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
      <div aria-hidden className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line sm:hidden"/>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-2xl font-extrabold">{title}</h2>
        <button aria-label="إغلاق" className="btn btn-soft !px-4" onClick={onClose}><X size={20} strokeWidth={2.4} aria-hidden/></button>
      </div>{children}</m.div></div>
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block mb-4"><span className="font-bold block mb-1.5">{label}</span>{children}</label>
}

/** Loading geometry = final geometry (hero 190 + 72px rows): no layout shift. */
export function PageSkeleton({ label }: { label?: string }) {
  return <div aria-label={label ?? 'loading'} aria-busy="true">
    <div className="skel h-[190px] mb-5 !rounded-[32px]"/>
    <div className="skel h-[54px] mb-4 !rounded-full"/>
    <div className="grid gap-3">{[0,1,2,3].map(i =>
      <div key={i} className="skel h-[72px] !rounded-3xl"/>)}</div>
  </div>
}
