import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import {
  feeStatusLabel,
  gradeLabel,
  paymentMethodLabel,
  planNameLabel,
  roleLabel,
  subscriptionStatusLabel,
  useLang,
} from '../lib/i18n'
import { formatDate, formatDateTime, formatMoney, formatPercent } from '../lib/format'
import { cn } from '../lib/utils'
import { useOnline } from './cocktail'

/**
 * Shared UI primitives — ONE contract (internals wave, FRONTEND_PLAN
 * I1/I2): every className goes through cn() (clsx + tailwind-merge)
 * so a caller's class REPLACES the default instead of fighting it by
 * CSS order (the white-on-white login bug), variants are declared
 * with cva (class-variance-authority — the variant table is data,
 * not hand-built string objects), Field owns label/required/hint/
 * error, and raw backend enums render only through EnumLabel /
 * StatusBadge. Touch targets are >=48px (min-h-12). Each component
 * keeps its `ui-*` marker class for the index.css spacing layer.
 */
export function Card({
  children,
  className = '',
  style,
  variant = 'default',
}: {
  children: ReactNode
  className?: string
  style?: CSSProperties
  /** Visual layer: glass (capped blur surfaces) / hero (black+red). */
  variant?: 'default' | 'glass' | 'hero'
}) {
  return (
    <div
      className={cn(
        'ui-card rounded-[2rem] border border-border bg-surface',
        variant === 'glass' && 'bb-glass',
        variant === 'hero' && 'bb-hero',
        className,
      )}
      style={style}
    >
      {children}
    </div>
  )
}

export const buttonVariants = cva(
  // Visual layer: every button is a capsule (owner reference,
  // adapted); primary carries the red glow, staff secondary stays
  // a soft pill with no colored glow (Option B guardrail).
  'ui-button bb-capsule inline-flex min-h-12 items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold leading-6 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bb-glow bg-accent text-on-accent hover:bg-accent-strong',
        secondary:
          'bb-chip border border-border bg-surface text-text hover:bg-surface-muted',
        danger: 'bb-glow bg-danger text-on-danger hover:bg-danger-strong',
        ghost: 'bg-transparent text-muted hover:bg-surface-muted',
      },
      size: {
        default: '',
        sm: 'px-3.5 py-2',
        lg: 'min-h-14 px-6 py-3 text-base',
      },
    },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
)

export type ButtonVariant = NonNullable<
  VariantProps<typeof buttonVariants>['variant']
>

export function Button({
  children,
  variant,
  size,
  className = '',
  loading = false,
  disabled,
  'aria-busy': ariaBusy,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    /** In-flight action: spinner + aria-busy, and the button cannot
     *  be tapped again (double-submit guard) until it clears. */
    loading?: boolean
  }) {
  return (
    <button
      // No default type: existing forms rely on implicit submit;
      // callers outside forms pass type="button" explicitly.
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || ariaBusy || undefined}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  )
}

const badgeVariants = cva(
  'inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5',
  {
    variants: {
      tone: {
        neutral: 'bg-surface-muted text-muted',
        accent: 'bg-accent-soft text-accent-soft-text',
        success: 'bg-success-soft text-success-soft-text',
        warning: 'bg-warning-soft text-warning',
        danger: 'bg-danger-soft text-danger-soft-text',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>

export function Badge({
  children,
  tone,
  className = '',
}: {
  children: ReactNode
  className?: string
} & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>
}

/**
 * EnumLabel: the ONLY way a raw backend enum (prep3 / partial /
 * STUDENT / starter / cash…) reaches the screen. Rendering a raw
 * grade_level value leaks machine values into the Arabic UI — the
 * grep-gate test fails on that pattern in components.
 */
export type EnumKind =
  | 'grade'
  | 'role'
  | 'feeStatus'
  | 'subscriptionStatus'
  | 'plan'
  | 'paymentMethod'
  | 'attendance'
  | 'draftStatus'

export function enumLabelText(
  t: ReturnType<typeof useLang>['t'],
  kind: EnumKind,
  value: string | null | undefined,
): string {
  switch (kind) {
    case 'grade':
      return gradeLabel(t, value)
    case 'role':
      return roleLabel(t, value)
    case 'feeStatus':
      return feeStatusLabel(t, value)
    case 'subscriptionStatus':
      return subscriptionStatusLabel(t, value)
    case 'plan':
      return planNameLabel(t, value)
    case 'paymentMethod':
      return paymentMethodLabel(t, value)
    case 'attendance':
      return value === 'present'
        ? t.statusPresent
        : value === 'absent'
          ? t.statusAbsent
          : value === 'late'
            ? t.statusLate
            : '—'
    case 'draftStatus':
      return value === 'awaiting_generation'
        ? t.draftStatusAwaiting
        : value === 'ready'
          ? t.draftStatusReady
          : value === 'published'
            ? t.draftStatusPublished
            : value === 'draft'
              ? t.draftStatusDraft
              : '—'
  }
}

export function EnumLabel({
  kind,
  value,
  className = '',
}: {
  kind: EnumKind
  value: string | null | undefined
  className?: string
}) {
  const { t } = useLang()
  return <span className={className}>{enumLabelText(t, kind, value)}</span>
}

/** One status→tone map for every status chip in the app. Red is
 *  reserved for danger/brand: paid green, partial amber, unpaid
 *  red; present green, late amber, absent red. */
const STATUS_TONES: Record<string, BadgeTone> = {
  paid: 'success',
  partial: 'warning',
  unpaid: 'danger',
  none: 'neutral',
  present: 'success',
  late: 'warning',
  absent: 'danger',
  active: 'success',
  trial: 'accent',
  past_due: 'warning',
  suspended: 'danger',
  cancelled: 'neutral',
  published: 'success',
  ready: 'accent',
  awaiting_generation: 'warning',
  draft: 'neutral',
  submitted: 'accent',
  graded: 'success',
  pending: 'warning',
}

export function StatusBadge({
  kind,
  value,
  className = '',
}: {
  kind: EnumKind
  value: string | null | undefined
  className?: string
}) {
  const { t } = useLang()
  const tone = (value && STATUS_TONES[value]) || 'neutral'
  return (
    <Badge tone={tone} className={className}>
      {enumLabelText(t, kind, value)}
    </Badge>
  )
}

/**
 * Input — forwardRef so react-hook-form's `register()` ref reaches
 * the real <input> (Phase H4: a plain function component dropped
 * the ref and form values were never tracked).
 */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input(props, ref) {
    return (
      <input
        ref={ref}
        {...props}
        className={cn(
          'ui-input bb-pill-input min-h-12 w-full border border-border-strong bg-surface px-5 py-2.5 text-[16px] leading-6 text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20 aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/20',
          props.className,
        )}
      />
    )
  },
)

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select(props, ref) {
    return (
      <select
        ref={ref}
        {...props}
        className={cn(
          'ui-input bb-pill-input min-h-12 w-full border border-border-strong bg-surface px-5 py-2.5 text-[16px] leading-6 text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 aria-[invalid=true]:border-danger',
          props.className,
        )}
      />
    )
  },
)

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea(props, ref) {
  return (
    <textarea
      ref={ref}
      {...props}
      className={cn(
        'ui-input min-h-12 w-full rounded-3xl border border-border-strong bg-surface px-5 py-3 text-[16px] leading-6 text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20 aria-[invalid=true]:border-danger',
        props.className,
      )}
    />
  )
})

/**
 * Field: label + required mark + hint + error in ONE place (I1).
 * The error is wired to the control with aria-describedby /
 * aria-invalid so screen readers announce it and the border turns
 * red. Errors render in place, under the field — never only a
 * toast the teacher has to hunt for. The label wraps the control
 * (implicit association, as before) unless the child is not a
 * single element.
 */
export function Field({
  label,
  children,
  required = false,
  hint,
  error,
  className = '',
}: {
  label: string
  children: ReactNode
  required?: boolean
  hint?: string
  error?: string | null
  className?: string
}) {
  const { t } = useLang()
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
        'aria-required': required || undefined,
      })
    : children
  return (
    <label className={cn('block', className)}>
      <span className="ui-field-label mb-2 block text-sm font-semibold leading-6 text-text">
        {label}
        {required && (
          <span className="ms-1.5 text-xs font-medium text-danger-text">
            * {t.fieldRequired}
          </span>
        )}
      </span>
      {control}
      {hint && !error && (
        <span id={hintId} className="mt-1.5 block text-xs leading-5 text-muted">
          {hint}
        </span>
      )}
      {error && (
        <span
          id={errorId}
          role="alert"
          className="mt-1.5 block text-sm font-medium leading-6 text-danger-text"
        >
          {error}
        </span>
      )}
    </label>
  )
}

export function Spinner({ label }: { label?: string }) {
  const { t } = useLang()
  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-3 px-4 py-10 text-muted">
      <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent/20 border-t-accent" />
      <span className="text-sm">{label ?? t.loading}</span>
    </div>
  )
}

/** Skeleton: a pulsing placeholder shaped like the content being
 *  loaded — the page keeps its layout instead of flashing. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      data-testid="skeleton"
      aria-hidden="true"
      className={cn('bb-skeleton rounded-xl bg-surface-muted', className)}
    />
  )
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  const { t } = useLang()
  return (
    <div role="status" aria-busy="true" aria-label={t.loading} className="space-y-4">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  )
}

/** PageSkeleton (F1): content-area placeholder while a lazy route
 *  chunk loads; the shell stays mounted around it. */
export function PageSkeleton() {
  return (
    <div>
      <Skeleton className="h-9 w-48 max-w-full" />
      <Skeleton className="mt-3 h-5 w-72 max-w-full" />
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <div className="mt-6">
        {/* SkeletonRows carries role="status" — the one loading
            announcement for the whole page placeholder. */}
        <SkeletonRows rows={4} />
      </div>
    </div>
  )
}

/**
 * HomeSkeleton (Phase D): hero-shaped placeholder for the student /
 * parent homes — same silhouette as the loaded page (peach hero,
 * next-session strip, stat cards) so the layout does not jump when
 * data lands on a slow connection, instead of a bare full spinner.
 */
export function HomeSkeleton() {
  const { t } = useLang()
  return (
    <div role="status" aria-busy="true" aria-label={t.loading} data-testid="home-skeleton">
      <Skeleton className="h-52 w-full rounded-[2rem] sm:h-60" />
      <Skeleton className="mt-6 h-20 w-full rounded-[2rem]" />
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-[2rem]" />
        ))}
      </div>
    </div>
  )
}

/**
 * Bidi-isolated value text (I2): money/percent/date/phone keep
 * their internal order inside Arabic sentences. MoneyText takes a
 * pre-formatted string; Money/PercentText/DateText take raw data
 * and run the formatting layer in the current language.
 */
export function MoneyText({ value, className = '' }: { value: string; className?: string }) {
  return <bdi className={className}>{value}</bdi>
}

export function Money({
  piasters,
  className = '',
}: {
  piasters: number
  className?: string
}) {
  const { lang } = useLang()
  return <bdi className={className}>{formatMoney(piasters, lang)}</bdi>
}

export function PercentText({
  rate,
  className = '',
}: {
  rate: number | null | undefined
  className?: string
}) {
  const { lang } = useLang()
  return <bdi className={className}>{formatPercent(rate, lang)}</bdi>
}

export function DateText({
  iso,
  withTime = false,
  className = '',
}: {
  iso: string
  withTime?: boolean
  className?: string
}) {
  const { lang } = useLang()
  return (
    <bdi className={className}>
      {withTime ? formatDateTime(iso, lang) : formatDate(iso, lang)}
    </bdi>
  )
}

export function PhoneText({
  phone,
  className = '',
}: {
  phone: string | null | undefined
  className?: string
}) {
  if (!phone) return <span className={className}>—</span>
  return (
    <bdi dir="ltr" className={cn('ltr', className)}>
      {phone}
    </bdi>
  )
}

export function EmptyState({
  message,
  action,
}: {
  message?: string
  action?: ReactNode
}) {
  const { t } = useLang()
  // Visual layer: an empty state is a brand moment (red-glow mark
  // + one clear next action), never a gray dead end — the student
  // who finds nothing must still feel Be Brand, not a dead app.
  return (
    <div className="bb-empty px-4 py-8 text-center">
      <p className="text-sm font-medium leading-6 text-muted">{message ?? t.empty}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang()
  // ONE sentence only: t.error is itself a full sentence ("couldn't
  // load… try again"), so heading + message read as the same line
  // twice. Show the specific message; fall back to the generic
  // sentence when the message is empty or already that generic line.
  const text = message.trim()
  const shown = !text || text === t.error || text === t.unknownError ? t.error : text
  return (
    <div role="alert" className="bb-error rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm leading-6 text-danger-soft-text">
      <p dir="auto" className="text-start font-semibold">
        {shown}
      </p>
      {onRetry && (
        <Button variant="secondary" className="mt-3" onClick={onRetry}>
          {t.retry}
        </Button>
      )}
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  // Cocktail identity (owner Dec 15): every screen opens on white
  // with a giant title, its last word orange, quiet subtitle,
  // actions below, explicit offline banner — never silent failure.
  const online = useOnline()
  const { t } = useLang()
  const words = title.trim().split(/\s+/)
  const accent = words.pop() ?? null
  return (
    <header className="bb-identity-head mb-7">
      <div className="flex items-center justify-between gap-3">
        <span className="bb-cocktail-brand" dir="ltr">
          BE<span aria-hidden>•</span>BRAND
        </span>
        <span className="bb-identity-dot" aria-hidden="true" />
      </div>
      <h1 className="bb-cocktail-title bb-identity-title">
        {words.join(' ')}
        {accent ? (
          <>
            {' '}
            <span className="bb-cocktail-accent">{accent}</span>
          </>
        ) : null}
      </h1>
      {subtitle && <p className="bb-cocktail-sub">{subtitle}</p>}
      {!online && (
        <p role="status" className="bb-cocktail-offline">
          {t.offlineNow}
        </p>
      )}
      {actions && (
        <div className="mt-4 flex w-full flex-wrap items-center gap-2.5 [&>*]:flex-1 sm:w-auto sm:[&>*]:flex-none">
          {actions}
        </div>
      )}
    </header>
  )
}

/** Count-up for stat numbers (motion system): animates the numeric
 *  part of a pre-formatted value, preserving prefix/suffix (ج.م, %).
 *  Reduced-motion / non-numeric values render instantly. */
export function AnimatedValue({ value }: { value: string }) {
  const match = value.match(/^([^0-9]*)([0-9][0-9,]*\.?[0-9]*)(.*)$/)
  const target = match ? parseFloat(match[2].replace(/,/g, '')) : NaN
  const [shown, setShown] = useState(0)
  const raf = useRef(0)
  useEffect(() => {
    if (!match || Number.isNaN(target) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(target); return }
    let start = -1; const dur = 700
    const tick = (now: number) => { if (start < 0) start = now; const k = Math.min(1, Math.max(0, (now - start) / dur)); setShown(target * (1 - Math.pow(1 - k, 3))); if (k < 1) raf.current = requestAnimationFrame(tick) }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  if (!match || Number.isNaN(target)) return <>{value}</>
  const decimals = match[2].includes('.') ? (match[2].split('.')[1]?.length ?? 0) : 0
  const num = shown.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return <>{match[1]}{num}{match[3]}</>
}

/** Animated success check (draw-in circle + tick). */
export function SuccessCheck({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <svg className={cn('bb-success-check text-success', className)} viewBox="0 0 56 56" fill="none" aria-hidden="true">
      <circle cx="28" cy="28" r="26" stroke="currentColor" strokeWidth="3" />
      <path d="M17 29l7 7 15-15" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Stat({
  label,
  value,
  sub,
}: {
  label: string
  value: string
  sub?: string
}) {
  return (
    <Card className="bb-stat relative overflow-hidden p-4 sm:p-5">
      <span
        className="bb-stat-bar absolute inset-y-4 start-0 w-1.5"
        aria-hidden="true"
      />
      <p className="ps-3 text-sm leading-6 text-muted">{label}</p>
      <p className="mt-1 ps-3 text-2xl font-extrabold leading-8 text-text sm:text-3xl sm:leading-9">
        <bdi><AnimatedValue value={value} /></bdi>
      </p>
      {sub && <p className="mt-1.5 ps-3 text-xs leading-5 text-faint">{sub}</p>}
    </Card>
  )
}

export function Pagination({
  page,
  perPage,
  total,
  onPage,
}: {
  page: number
  perPage: number
  total: number
  onPage: (page: number) => void
}) {
  const { t } = useLang()
  const pages = Math.max(1, Math.ceil(total / perPage))
  // After a delete/filter the current page can pass the last page:
  // never display "page 10 of 9" or strand the user past the end.
  const safePage = Math.min(page, pages)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-muted sm:px-5">
      <span className="tabular-nums">
        {t.page} <bdi>{safePage}</bdi> {t.of} <bdi>{pages}</bdi> · {t.total}:{' '}
        <bdi>{total}</bdi>
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={safePage <= 1} onClick={() => onPage(safePage - 1)}>
          {t.previous}
        </Button>
        <Button variant="secondary" disabled={safePage >= pages} onClick={() => onPage(safePage + 1)}>
          {t.next}
        </Button>
      </div>
    </div>
  )
}

/**
 * Client pagination for endpoints that still return a bare array
 * (no page/per_page server-side yet): render 20/page so a big org
 * never mounts hundreds of rows on a low-end phone. Payload is
 * still fetch-all — the backend list endpoints named in the audit
 * report need page/per_page to fix that half.
 */
export function useClientPage<T>(items: T[], perPage = 20) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(items.length / perPage))
  const safePage = Math.min(page, pages)
  return {
    page: safePage,
    setPage,
    total: items.length,
    perPage,
    pageItems: items.slice((safePage - 1) * perPage, safePage * perPage),
  }
}
