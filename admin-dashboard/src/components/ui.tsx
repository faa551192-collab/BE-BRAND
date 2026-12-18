import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as RadixDialog from '@radix-ui/react-dialog'
import { API_URL } from '../lib/api'
import { m, useReducedMotion } from '../lib/motion-lite'
import { SPRING } from './motion'
import { Check, CircleAlert, CircleUserRound, Eye, EyeOff, Info, Minus, Search, SlidersHorizontal, TriangleAlert, Upload, X, type LucideIcon } from 'lucide-react'
import { enumLabel, formatPercent, moneyParts, weekdayShort } from '../lib/format'
import { useLang } from '../lib/i18n'
// Motion-library wiring (initial bundle: single-moment imports only,
// never a whole domain index). Domain moments are passed in by pages
// via States `moments`; defaults below are the generic state domains.
import { DialogsEnter } from '../motion/domains/dialogs/DialogsEnter'
import { DialogsPress } from '../motion/domains/dialogs/DialogsPress'
import { DialogsHighlight } from '../motion/domains/dialogs/DialogsHighlight'
import { DialogsIdle } from '../motion/domains/dialogs/DialogsIdle'
import { SearchEnter } from '../motion/domains/search/SearchEnter'
import { SearchPress } from '../motion/domains/search/SearchPress'
import { ListsEnter } from '../motion/domains/lists/ListsEnter'
import { ListsHighlight } from '../motion/domains/lists/ListsHighlight'
import { FeedbackExit } from '../motion/domains/feedback/FeedbackExit'
import { Pill } from '../motion/highlighters/Pill'
import { CheckDraw } from '../motion/highlighters/CheckDraw'
import { RingProgress } from '../motion/highlighters/RingProgress'
import { TabSwap } from '../motion/transitions/TabSwap'
import { ToastIn } from '../motion/transitions/ToastIn'
import { Slide } from '../motion/primitives/Slide'
import { DotTrail } from '../motion/highlighters/DotTrail'
import { useCountUp } from '../motion/hooks/useCountUp'
import { useReducedSafe } from '../motion/hooks/useReducedSafe'

/** One motion-library moment component (block wrapper, className pass-through). */
import type { Moment } from './states'
export type { Moment }
export { States, PageSkeleton, EmptyState, ErrorState } from './states'

/** Bidi-safe amount: isolated LTR run, Arabic unit label. */
export function Money({ piasters, className }: { piasters: unknown; className?: string }) {
  const { lang } = useLang()
  const parts = moneyParts(piasters, lang)
  if (!parts) return null
  return <span className={`bidi-isolate inline-flex items-baseline gap-1 ${className ?? ''}`}>
    <span dir="ltr" className="bidi-isolate">{parts.amount}</span><span>{parts.unit}</span></span>
}
/** Bidi-safe inline run (phone, code, number) inside Arabic text. */
export function Bidi({ children, className }: { children: ReactNode; className?: string }) {
  return <span dir="ltr" className={`bidi-isolate ${className ?? ''}`}>{children}</span>
}
/** Bidi-safe percent (C2): always "100%", never "%100" in RTL. */
export function Percent({ value, className }: { value: unknown; className?: string }) {
  return <bdi dir="ltr" className={`bidi-isolate ${className ?? ''}`}>{formatPercent(value)}</bdi>
}

export function Title({ children }: { children: string }) {
  // BRAIN_SPEC_01: clean single-colour title — no split last word,
  // no blue pill/highlight fragment. Wave 2A: tx() translates known
  // Arabic UI titles under bb-lang=en; user data passes through.
  const { tx } = useLang()
  return <h1 dir="auto" className="text-[1.65rem] font-extrabold leading-tight text-navy" style={{ textWrap: 'balance' }}>{tx(children)}</h1>
}
export function PageHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  const { tx } = useLang()
  return <header className="mb-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><Title>{title}</Title>{sub && <Slide><p className="text-muted mt-1 text-sm font-semibold leading-relaxed">{tx(sub)}</p></Slide>}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div></header>
}
/** Gradient hero card: label, big white KPI number, small badge. */
export function HeroCard({ label, value, badge, children }: {
  label: string; value: string; badge?: string; children?: ReactNode }) {
  const { tx } = useLang()
  const reduce = useReducedMotion()
  return <m.section className="hero-card hero-compact px-5 py-4 mb-4"
    initial={reduce ? false : { opacity: 0, y: 48, scale: .97 }}
    animate={{ opacity: 1, y: 0, scale: 1 }} transition={SPRING}>
    <div className="relative flex items-start justify-between gap-2">
      <div className="text-sm font-semibold" style={{ color: 'color-mix(in oklch, var(--bb-white) 78%, transparent)' }}>{tx(label)}</div>
      {badge && <span className="status flex-none" style={{
        background: 'color-mix(in oklch, var(--bb-white) 18%, transparent)',
        color: 'var(--bb-white)', boxShadow: 'inset 0 0 0 1px color-mix(in oklch, var(--bb-white) 35%, transparent)',
      }}>{tx(badge)}</span>}
    </div>
    <div className={`relative ${value.length >= 14 ? 'text-2xl' : 'kpi-hero'} my-1 break-words`}><bdi>{value}</bdi></div>
    {children && <div className="relative hero-divider pt-3 mt-3 text-sm font-semibold" style={{ color: 'color-mix(in oklch, var(--bb-white) 88%, transparent)' }}>{children}</div>}
  </m.section>
}
/** Circular icon badge >= 44px (DNA), 8px gap to its label. */
export function IconBadge({ icon: Icon, solid, large }: {
  icon: LucideIcon; solid?: boolean; large?: boolean }) {
  return <span aria-hidden className={`icon-badge ${solid ? 'icon-badge-solid' : ''} ${large ? 'icon-badge-lg' : ''}`}>
    <Icon size={large ? 24 : 20} strokeWidth={1.5}/></span>
}
/** Progress ring: world-primary arc on a surface disc, spring-drawn. */
export function Ring({ pct }: { pct: number }) {
  const reduce = useReducedSafe()
  const c = 2 * Math.PI * 34
  const clamped = Math.min(100, Math.max(0, pct))
  const shown = useCountUp(Math.round(clamped))
  return <RingProgress className="inline-block shrink-0"><svg width="72" height="72" viewBox="0 0 84 84" role="img" aria-label={formatPercent(pct)}>
    <circle cx="42" cy="42" r="40" fill="var(--bb-white)"/>
    <circle cx="42" cy="42" r="34" fill="none" stroke="var(--w-tint)" strokeWidth="9"/>
    <m.circle cx="42" cy="42" r="34" fill="none" stroke="var(--w-primary)" strokeWidth="9" strokeLinecap="round"
      strokeDasharray={c} transform="rotate(-90 42 42)"
      initial={{ strokeDashoffset: reduce ? c - c * clamped / 100 : c }}
      animate={{ strokeDashoffset: c - c * clamped / 100 }}
      transition={reduce ? { duration: 0 } : { ...SPRING, delay: .35 }}/>
    <text x="42" y="48" textAnchor="middle" fill="var(--w-text)" fontWeight="800">{formatPercent(shown)}</text></svg></RingProgress>
}

/* ---- status: Arabic label + blue tone by fill depth ---- */
type Tone = 'success' | 'warning' | 'error' | 'info' | 'faint'
const STATUS: Record<string, [string, Tone]> = {
  present: ['حاضر', 'success'], absent: ['غائب', 'error'], late: ['متأخر', 'warning'],
  paid: ['مدفوع', 'success'], partial: ['جزئي', 'info'], overdue: ['متأخر السداد', 'error'],
  unpaid: ['غير مدفوع', 'warning'], waived: ['معفي', 'faint'], none: ['بدون رسوم', 'faint'],
  active: ['نشط', 'success'], trial: ['تجريبي', 'info'], pending: ['قيد المراجعة', 'info'],
  approved: ['مقبول', 'success'], rejected: ['مرفوض', 'error'],
  submitted: ['تم التسليم', 'success'], missing: ['لم يسلّم', 'error'],
  open: ['مفتوح', 'info'], closed: ['مغلق', 'faint'], draft: ['مسودة', 'faint'],
  published: ['منشور', 'success'], scheduled: ['مجدول', 'error'], connected: ['متصل', 'success'], disconnected: ['غير متصل', 'faint'],
  ok: ['سليم', 'success'], expired: ['منتهي', 'error'], cancelled: ['ملغي', 'faint'],
  true: ['نعم', 'info'], false: ['لا', 'faint'],
  inactive: ['غير نشط', 'faint'], trialing: ['تجريبي', 'info'],
  suspended: ['موقوف', 'error'], archived: ['مؤرشف', 'faint'],
  payment: ['دفع مصروفات', 'info'], session: ['حصة', 'info'],
  exam: ['امتحان', 'info'], homework: ['واجب', 'info'], fee: ['رسوم', 'info'],
}
export function statusMeta(v: unknown): { label: string; tone: Tone } | null {
  if (v === null || v === undefined || v === '') return null
  const key = String(v).toLowerCase()
  const hit = STATUS[key]
  // Unknown codes get their Arabic enum label, never the raw code.
  const label = enumLabel(v); return hit ? { label: hit[0], tone: hit[1] } : label ? { label, tone: 'info' } : null
}
const TONE_ICON: Record<Tone, LucideIcon> = {
  success: Check, warning: TriangleAlert, error: CircleAlert, info: Info, faint: Minus,
}
export function StatusChip({ value }: { value: unknown }) {
  const { tx } = useLang()
  const meta = statusMeta(value)
  if (!meta) return null
  const Icon = TONE_ICON[meta.tone]
  const Wrap = meta.tone === 'success' ? CheckDraw : Pill
  return <Wrap className="inline-block"><span className={`status status-${meta.tone}`}>
    <Icon size={16} strokeWidth={1.5} aria-hidden/>{tx(meta.label)}</span></Wrap>
}

/** Avatar: photo/avatar_url if the backend gives one, else blue initials. */
/** Clean avatar initials (C7): Arabic names show ONE clear letter
 *  (titles like أستاذ/أستاذة skipped — never clipped fragments such
 *  as «أم»/«أس»); Latin names show up to two initials. */
export function initialsOf(name?: string | null): string {
  const clean = (name ?? '').trim()
  if (!clean || clean === '—') return ''
  const titles = new Set(['أستاذ', 'أستاذة', 'الأستاذ', 'الأستاذة', 'مستر', 'مس', 'دكتور', 'دكتورة', 'Mr', 'Mrs', 'Miss', 'Dr'])
  const words = clean.split(/\s+/).filter(w => !titles.has(w))
  if (!words.length) return ''
  if (/[\u0600-\u06FF]/.test(words[0])) return words[0].charAt(0)
  return words.slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('')
}
export function Avatar({ name, src, size = 48, soft }: {
  name?: string | null; src?: unknown; size?: number; soft?: boolean }) {
  const [broken, setBroken] = useState(false)
  const url = typeof src === 'string' && src ? (src.startsWith('http') ? src : `${API_URL}${src.startsWith('/') ? '' : '/'}${src}`) : null
  const initials = initialsOf(name)
  return <span className={`avatar ${soft ? 'avatar-soft' : ''}`} aria-hidden
    style={{ width: size, height: size, fontSize: Math.round(size * .36) }}>
    {url && !broken ? <img src={url} alt="" onError={() => setBroken(true)}/>
      : initials || <CircleUserRound size={Math.round(size * .62)} strokeWidth={1.5} aria-hidden/>}
  </span>
}

/** Capsule search with the royal filter circle on its end. */
export function SearchCapsule({ value, onChange, placeholder, filterOpen, onFilter, filterLabel, glass }: {
  value: string; onChange: (v: string) => void; placeholder: string
  filterOpen?: boolean; onFilter?: () => void; filterLabel?: string; glass?: boolean }) {
  const { t } = useLang()
  return <SearchEnter><div className={`search-capsule ${glass ? 'glass-search' : ''}`}>
    <Search aria-hidden size={20} strokeWidth={1.5} className="ms-3 shrink-0 text-faint"/>
    <input dir="auto" value={value} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} aria-label={placeholder} type="search"/>
    {value && <button type="button" aria-label={t('clearSearch')}
      className="chip min-h-12 min-w-12 justify-center !px-3" onClick={() => onChange('')}><X size={16} strokeWidth={1.5} aria-hidden/></button>}
    {onFilter && <SearchPress className="flex-none"><button type="button" className="filter-circle" aria-expanded={!!filterOpen}
      aria-label={filterLabel ?? t('filters')} onClick={onFilter}><SlidersHorizontal size={20} strokeWidth={1.5} aria-hidden/></button></SearchPress>}
  </div></SearchEnter>
}

/** Day strip — selected day is a royal capsule, dot = has events. */
export function DayStrip({ days, selected, onSelect, marked }: {
  days: Date[]; selected: string; onSelect: (iso: string) => void; marked?: Set<string> }) {
  const { lang, tx } = useLang()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    stripRef.current?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [selected])
  return <div ref={stripRef} className="day-strip" role="group" aria-label={tx('أيام')}>
    {days.map(d => {
      const key = iso(d); const on = key === selected
      return <TabSwap key={key} className="flex-none"><button type="button" aria-pressed={on}
        className={`day ${on ? 'day-on' : ''}`} onClick={() => onSelect(key)}>
        <span className="text-xs max-w-full truncate px-0.5">{weekdayShort(d, lang)}</span>
        <span className="text-lg font-extrabold leading-none">{d.getDate()}</span>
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


/** Transient notice with a real dismiss phase: Moment in, ExitMoment
    out (the only place Exit moments run), then onClose. 48px close. */
export function DismissibleNotice({ children, onClose, Moment: InMoment, ExitMoment, className }: {
  children: ReactNode; onClose: () => void
  Moment?: Moment; ExitMoment?: Moment; className?: string }) {
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const { t } = useLang()
  const Wrap = leaving ? (ExitMoment ?? FeedbackExit) : (InMoment ?? ToastIn)
  return <Wrap><div role="status"
    className={className ?? 'mb-4 soft-card p-4 font-bold flex items-center gap-3'}>
    <span className="flex-1 min-w-0 flex items-center gap-3">{children}</span>
    <button type="button" aria-label={t('closeNotice')} disabled={leaving}
      className="h-12 w-12 flex-none rounded-full grid place-items-center"
      onClick={() => { setLeaving(true); timer.current = setTimeout(onClose, 340) }}>
      <X size={20} strokeWidth={1.5} aria-hidden/></button>
  </div></Wrap>
}

export function Dialog({ open, title, onClose, children }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { t, tx } = useLang()
  return <RadixDialog.Root open={open} onOpenChange={v => { if (!v) onClose() }}>
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-50 bg-navy/50"/>
      <RadixDialog.Content aria-describedby={undefined}
        className="fixed z-50 inset-x-0 bottom-0 sm:inset-0 sm:m-auto sm:h-fit w-full max-w-lg bg-white max-h-[92dvh] overflow-auto rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
        <DialogsEnter><DialogsIdle className="sm:hidden"><div aria-hidden className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line"/></DialogsIdle>
        <div className="flex justify-between items-center mb-4">
          <DialogsHighlight className="inline-block"><RadixDialog.Title dir="auto" className="text-2xl font-extrabold">{tx(title)}</RadixDialog.Title></DialogsHighlight>
          <DialogsPress className="inline-block"><RadixDialog.Close aria-label={t('close')} className="btn btn-soft !px-4"><X size={20} strokeWidth={1.5} aria-hidden/></RadixDialog.Close></DialogsPress>
        </div>{children}</DialogsEnter>
      </RadixDialog.Content>
    </RadixDialog.Portal></RadixDialog.Root>
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const { tx } = useLang()
  return <label className="field block mb-4"><span className="field-label">{tx(label)}</span>{children}</label>
}
export function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useLang()
  const [show, setShow] = useState(false)
  return <span className="password-wrap block">
    <input dir="ltr" {...props} className={`input ${props.className ?? ''}`} type={show ? 'text' : 'password'}/>
    <button type="button" className="password-toggle" aria-pressed={show}
      aria-label={show ? t('hidePassword') : t('showPassword')} onClick={() => setShow(v => !v)}>
      {show ? <EyeOff size={20} aria-hidden/> : <Eye size={20} aria-hidden/>}</button></span>
}
export function FileInput({ accept, onFile, label = 'اختر ملفًا' }: {
  accept?: string; onFile: (f: File) => void; label?: string }) {
  const { tx } = useLang()
  const [name, setName] = useState('')
  return <span className="file-input">
    <Upload size={20} aria-hidden/><span className="flex-1 min-w-0 truncate">{name || tx(label)}</span>
    {name && <button type="button" aria-label={tx('حذف الملف')} className="h-12 w-12 grid place-items-center flex-none"
      onClick={e => { e.preventDefault(); setName('') }}><X size={16} aria-hidden/></button>}
    <input type="file" accept={accept} aria-label={tx(label)}
      onChange={e => { const f = e.target.files?.[0]; if (f) { setName(f.name); onFile(f) } }}/></span>
}
export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { tx } = useLang()
  return <span className="color-input">
    <input type="color" value={value} aria-label={tx('اختر اللون')} onChange={e => onChange(e.target.value)}/>
    <bdi dir="ltr" className="font-bold">{value}</bdi></span>
}

