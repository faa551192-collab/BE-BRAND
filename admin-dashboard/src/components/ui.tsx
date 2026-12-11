import {
  forwardRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { useLang } from '../lib/i18n'
import { cn } from '../lib/utils'

/**
 * Shared UI (Phase H4): every class here uses design tokens
 * (bg-surface, text-text, border-border…) instead of raw slate hex
 * values, so the components render correctly in light and dark.
 * Phase 20B: each component also carries a `ui-*` marker class so the
 * Swiss Daylight spacing layer in index.css (scoped to
 * `.admin-daylight`) can give teacher/admin roomier controls without
 * touching the student cinema screens or the login page, which reuse
 * these same components.
 */
export function Card({
  children,
  className = '',
  style,
}: {
  children: ReactNode
  className?: string
  style?: CSSProperties
}) {
  return (
    <div
      // cn() (tailwind-merge): a caller's bg-*/border-* must REPLACE
      // the defaults, not fight them by CSS order — plain concat made
      // the dark login card render white (bg-surface won) with a
      // white heading on it.
      className={cn(
        'ui-card rounded-2xl border border-border bg-surface shadow-sm',
        className,
      )}
      style={style}
    >
      {children}
    </div>
  )
}

export function Button({
  children,
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' }) {
  const styles = {
    primary: 'bg-accent text-white hover:bg-accent-strong disabled:opacity-50',
    secondary: 'bg-surface text-text border border-border hover:bg-surface-muted',
    danger: 'bg-danger text-white hover:bg-danger-strong disabled:opacity-50',
    ghost: 'bg-transparent text-muted hover:bg-surface-muted',
  }[variant]
  return (
    <button
      // Phase H3: 44px minimum touch target (min-h-11) — a teacher
      // tapping on a phone must hit the button first time, every time.
      // Phase 17 Step 10: cn() (tailwind-merge) so a caller's
      // className really overrides the variant — plain concat left
      // BOTH bg-accent and the caller's bg-* in the list and the
      // login button rendered the wrong accent instead of brand red.
      className={cn(
        'ui-button inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold leading-6 transition active:scale-[0.98] disabled:cursor-not-allowed',
        styles,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

/**
 * Input — forwardRef so react-hook-form's `register()` ref reaches the
 * real <input>. (Phase H4 fix: as a plain function component React 18
 * dropped the ref with "Function components cannot be given refs", so
 * the form's values were never tracked and a valid student create
 * always failed validation with "expected string, received undefined".)
 */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input(props, ref) {
    return (
      <input
        ref={ref}
        {...props}
        className={cn(
          'ui-input min-h-12 w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-base leading-6 text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20',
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
          'ui-input min-h-12 w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-base leading-6 text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent/20',
          props.className,
        )}
      />
    )
  },
)

/** Phase 17 Step 7: multi-line text input (homework answers), same
 * styling as Input. */
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea(props, ref) {
  return (
    <textarea
      ref={ref}
      {...props}
      className={cn(
        'ui-input min-h-12 w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-base leading-6 text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20',
        props.className,
      )}
    />
  )
})

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="ui-field-label mb-2 block text-sm font-semibold leading-6 text-text">{label}</span>
      {children}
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

/**
 * Skeleton (Phase H1): a pulsing placeholder shaped like the content
 * being loaded — the page keeps its layout instead of flashing a
 * spinner, so it feels faster and does not jump when data arrives.
 */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      data-testid="skeleton"
      aria-hidden="true"
      className={`animate-pulse rounded-xl bg-surface-muted ${className}`}
    />
  )
}

/** Skeleton for a stats row (Dashboard) or a table card (Students). */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  )
}

/**
 * PageSkeleton (F1): content-area placeholder shown while a lazy
 * route chunk loads. The shell (sidebar/header/bottom nav) stays
 * mounted around it — navigation never blanks the whole screen.
 */
export function PageSkeleton() {
  const { t } = useLang()
  return (
    <div role="status" aria-busy="true" aria-label={t.loading}>
      <Skeleton className="h-9 w-48 max-w-full" />
      <Skeleton className="mt-3 h-5 w-72 max-w-full" />
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <div className="mt-6" aria-hidden="true">
        <SkeletonRows rows={4} />
      </div>
      <span className="sr-only">{t.loading}</span>
    </div>
  )
}

/**
 * MoneyText: bidi-isolated money («200 ج.م» keeps that order inside
 * Arabic sentences and LTR containers alike).
 */
export function MoneyText({ value, className = '' }: { value: string; className?: string }) {
  return <bdi className={className}>{value}</bdi>
}

export function EmptyState({
  message,
  action,
}: {
  message?: string
  action?: ReactNode
}) {
  const { t } = useLang()
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-sm leading-6 text-muted">{message ?? t.empty}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang()
  return (
    <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm leading-6 text-danger">
      <p className="font-semibold">{t.error}</p>
      <p className="mt-1 ltr text-left" dir="ltr">
        {message}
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
  return (
    <div className="mb-8 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold leading-9 text-text">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm leading-6 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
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
    <Card className="p-4 sm:p-5">
      <p className="text-sm leading-6 text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold leading-8 text-text sm:text-3xl sm:leading-9">
        <bdi>{value}</bdi>
      </p>
      {sub && <p className="mt-1.5 text-xs leading-5 text-faint">{sub}</p>}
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-muted sm:px-5">
      <span>
        {t.page} {page} {t.of} {pages} · {t.total}: {total}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t.previous}
        </Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          {t.next}
        </Button>
      </div>
    </div>
  )
}
