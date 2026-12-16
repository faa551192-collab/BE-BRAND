import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { useLang } from '../lib/i18n'
import { API_URL } from '../lib/api'
import { m, useReducedMotion } from 'motion/react'
import { HeroMark, SPRING, kindForPath } from './motion'
import { AlertCircle, CircleUserRound, Inbox, Search, SlidersHorizontal, X } from 'lucide-react'
import { enumLabel } from '../lib/format'
// Motion-library wiring (initial bundle: single-moment imports only,
// never a whole domain index). Domain moments are passed in by pages
// via States `moments`; defaults below are the generic state domains.
import { LoadingLoading } from '../motion/domains/loading/LoadingLoading'
import { EmptyEmpty } from '../motion/domains/empty/EmptyEmpty'
import { ErrorsError } from '../motion/domains/errors/ErrorsError'
import { ErrorsPress } from '../motion/domains/errors/ErrorsPress'
import { DialogsEnter } from '../motion/domains/dialogs/DialogsEnter'
import { DialogsPress } from '../motion/domains/dialogs/DialogsPress'
import { DialogsHighlight } from '../motion/domains/dialogs/DialogsHighlight'
import { DialogsIdle } from '../motion/domains/dialogs/DialogsIdle'
import { SearchEnter } from '../motion/domains/search/SearchEnter'
import { SearchPress } from '../motion/domains/search/SearchPress'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { ListsHighlight } from '../motion/domains/lists/ListsHighlight'
import { FormsEnter } from '../motion/domains/forms/FormsEnter'
import { FeedbackExit } from '../motion/domains/feedback/FeedbackExit'
import { Marker } from '../motion/highlighters/Marker'
import { Pill } from '../motion/highlighters/Pill'
import { CheckDraw } from '../motion/highlighters/CheckDraw'
import { RingProgress } from '../motion/highlighters/RingProgress'
import { TabSwap } from '../motion/transitions/TabSwap'
import { ToastIn } from '../motion/transitions/ToastIn'
import { Shimmer } from '../motion/primitives/Shimmer'
import { Slide } from '../motion/primitives/Slide'
import { Pop } from '../motion/primitives/Pop'
import { Spin } from '../motion/primitives/Spin'
import { Sweep } from '../motion/primitives/Sweep'
import { CrossDraw } from '../motion/highlighters/CrossDraw'
import { DotTrail } from '../motion/highlighters/DotTrail'
import { SheetUp } from '../motion/transitions/SheetUp'
import { useCountUp } from '../motion/hooks/useCountUp'
import { useReducedSafe } from '../motion/hooks/useReducedSafe'

/** One motion-library moment component (block wrapper, className pass-through). */
export type Moment = ComponentType<{ children: ReactNode; className?: string }>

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
    <Marker className="inline-block"><span className="bg-ink text-white rounded-2xl px-3 py-0.5 inline-block -rotate-1">{last}</span></Marker></h1>
}
export function PageHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return <header className="mb-5">
    <div className="text-xs font-bold tracking-widest text-faint mb-2">BE•BRAND</div>
    <div className="flex items-start justify-between gap-3">
      <div><Title>{title}</Title>{sub && <Slide><p className="text-muted mt-2 font-semibold">{sub}</p></Slide>}</div>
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
  const reduce = useReducedSafe()
  const c = 2 * Math.PI * 34
  const clamped = Math.min(100, Math.max(0, pct))
  const shown = useCountUp(Math.round(clamped))
  return <RingProgress className="inline-block shrink-0"><svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label={`${pct}%`}>
    <circle cx="42" cy="42" r="40" fill="#ffffff"/>
    <circle cx="42" cy="42" r="34" fill="none" stroke="#eaf2fe" strokeWidth="9"/>
    <m.circle cx="42" cy="42" r="34" fill="none" stroke="#1d6ff2" strokeWidth="9" strokeLinecap="round"
      strokeDasharray={c} transform="rotate(-90 42 42)"
      initial={{ strokeDashoffset: reduce ? c - c * clamped / 100 : c }}
      animate={{ strokeDashoffset: c - c * clamped / 100 }}
      transition={reduce ? { duration: 0 } : { ...SPRING, delay: .35 }}/>
    <text x="42" y="48" textAnchor="middle" fill="#10233f" fontWeight="800">{shown}%</text></svg></RingProgress>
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
  const meta = statusMeta(value)
  if (!meta) return <Pill className="inline-block"><span className="status status-faint">غير محدد</span></Pill>
  const Wrap = meta.tone === 'solid' ? CheckDraw : Pill
  return <Wrap className="inline-block"><span className={`status status-${meta.tone}`}>{meta.label}</span></Wrap>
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
  return <SearchEnter><div className="search-capsule">
    <Search aria-hidden size={21} strokeWidth={2.4} className="ms-3 shrink-0 text-faint"/>
    <input value={value} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} aria-label={placeholder} type="search"/>
    {value && <button type="button" aria-label="مسح البحث"
      className="chip !min-h-9 !px-3" onClick={() => onChange('')}><X size={16} strokeWidth={2.4} aria-hidden/></button>}
    {onFilter && <SearchPress className="flex-none"><button type="button" className="filter-circle" aria-expanded={!!filterOpen}
      aria-label={filterLabel ?? 'فلاتر'} onClick={onFilter}><SlidersHorizontal size={20} strokeWidth={2.3} aria-hidden/></button></SearchPress>}
  </div></SearchEnter>
}

/** Day strip — selected day is a royal capsule, dot = has events. */
export function DayStrip({ days, selected, onSelect, marked }: {
  days: Date[]; selected: string; onSelect: (iso: string) => void; marked?: Set<string> }) {
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  return <div className="day-strip" role="tablist" aria-label="أيام">
    {days.map(d => {
      const key = iso(d); const on = key === selected
      return <TabSwap key={key} className="flex-none"><button role="tab" aria-selected={on}
        className={`day ${on ? 'day-on' : ''}`} onClick={() => onSelect(key)}>
        <span className="text-xs">{d.toLocaleDateString('ar-EG', { weekday: 'short' })}</span>
        <span className="text-xl font-extrabold leading-none">{d.getDate()}</span>
        {marked?.has(key)
          ? (on ? <DotTrail className="inline-block"><span className="dot block" aria-hidden/></DotTrail>
                : <span className="dot" aria-hidden/>)
          : <span className="dot opacity-0" aria-hidden/>}
      </button></TabSwap>
    })}
  </div>
}

export interface TimelineEntry { id: string; title: string; sub?: string; when?: string; strong?: boolean }
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length) return null
  return <ListsEnter><div className="timeline grid gap-4">
    {entries.map((e, i) => {
      const item = <div className="timeline-item">
        <span className={`timeline-dot ${e.strong ? '' : 'timeline-dot-soft'}`} aria-hidden/>
        <div className="font-extrabold">{e.title}</div>
        {e.sub && <div className="text-muted font-semibold text-sm">{e.sub}</div>}
        {e.when && <div className="text-faint text-sm font-semibold">{e.when}</div>}
      </div>
      return i === 0
        ? <ListsHighlight key={e.id}>{item}</ListsHighlight>
        : <div key={e.id}>{item}</div>
    })}
  </div></ListsEnter>
}

export function States({ loading, error, empty, reload, moments, children }: {
  loading: boolean; error: string | null; empty?: boolean; reload: () => void
  /** Domain moments for this screen's states (defaults: loading/empty/errors domains). */
  moments?: { loading?: Moment; error?: Moment; empty?: Moment }
  children: ReactNode }) {
  const { t } = useLang()
  const Loading = moments?.loading ?? LoadingLoading
  const ErrorMoment = moments?.error ?? ErrorsError
  const Empty = moments?.empty ?? EmptyEmpty
  if (loading) return <Loading><PageSkeleton label={t('loading')}/></Loading>
  if (error) return <ErrorMoment><div role="alert" className="alert-mono p-6 text-center">
    <CrossDraw className="inline-block"><Pop className="inline-block"><div aria-hidden className="mx-auto mb-3 h-12 w-12 rounded-full bg-ink text-white grid place-items-center"><AlertCircle size={26} strokeWidth={2.3}/></div></Pop></CrossDraw>
    <p className="font-bold mb-3">{error}</p>
    <ErrorsPress className="inline-block"><button className="btn btn-primary" onClick={reload}>{t('retry')}</button></ErrorsPress></div></ErrorMoment>
  if (empty) return <Empty><div className="soft-card p-10 text-center">
    <div aria-hidden className="mx-auto mb-3 h-14 w-14 rounded-full bg-soft text-ink grid place-items-center"><Inbox size={28} strokeWidth={2.1}/></div>
    <p className="font-bold">{t('empty')}</p></div></Empty>
  return <>{children}</>
}

/** Transient notice with a real dismiss phase: Moment in, ExitMoment
    out (the only place Exit moments run), then onClose. 48px close. */
export function DismissibleNotice({ children, onClose, Moment: InMoment, ExitMoment, className }: {
  children: ReactNode; onClose: () => void
  Moment?: Moment; ExitMoment?: Moment; className?: string }) {
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const Wrap = leaving ? (ExitMoment ?? FeedbackExit) : (InMoment ?? ToastIn)
  return <Wrap><div role="status"
    className={className ?? 'mb-4 soft-card p-4 font-bold flex items-center gap-3'}>
    <span className="flex-1 min-w-0 flex items-center gap-3">{children}</span>
    <button type="button" aria-label="إغلاق التنبيه" disabled={leaving}
      className="h-12 w-12 flex-none rounded-full grid place-items-center"
      onClick={() => { setLeaving(true); timer.current = setTimeout(onClose, 340) }}>
      <X size={20} strokeWidth={2.4} aria-hidden/></button>
  </div></Wrap>
}

export function Dialog({ open, title, onClose, children }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [open, onClose])
  if (!open) return null
  return <div className="fixed inset-0 z-50 bg-navy/50 flex items-end sm:items-center justify-center"
    role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
    <DialogsEnter className="w-full max-w-lg"><div onClick={e => e.stopPropagation()}
      className="bg-white w-full max-h-[92dvh] overflow-auto rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
      <DialogsIdle className="sm:hidden"><div aria-hidden className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line"/></DialogsIdle>
      <div className="flex justify-between items-center mb-4">
        <DialogsHighlight className="inline-block"><h2 className="text-2xl font-extrabold">{title}</h2></DialogsHighlight>
        <DialogsPress className="inline-block"><button aria-label="إغلاق" className="btn btn-soft !px-4" onClick={onClose}><X size={20} strokeWidth={2.4} aria-hidden/></button></DialogsPress>
      </div>{children}</div></DialogsEnter></div>
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <FormsEnter><label className="block mb-4"><span className="font-bold block mb-1.5">{label}</span>{children}</label></FormsEnter>
}

/** Loading geometry = final geometry (hero 190 + 72px rows): no layout shift. */
export function PageSkeleton({ label }: { label?: string }) {
  return <div aria-label={label ?? 'loading'} aria-busy="true">
    <Shimmer><div className="skel h-[190px] mb-5 !rounded-[32px]"/></Shimmer>
    <Spin><div className="skel h-[54px] mb-4 !rounded-full"/></Spin>
    <div className="grid gap-3">{[0,1,2,3].map(i => {
      const bar = <div className="skel h-[72px] !rounded-3xl"/>
      return i === 0 ? <Sweep key={i}>{bar}</Sweep>
        : i === 1 ? <SheetUp key={i}>{bar}</SheetUp>
        : <div key={i}>{bar}</div>
    })}</div>
  </div>
}
