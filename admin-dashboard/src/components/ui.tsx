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
      className={`ui-card rounded-2xl border border-border bg-surface shadow-sm ${className}`}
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
        'ui-button inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed',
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
        className={`ui-input min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20 ${props.className ?? ''}`}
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
        className={`ui-input min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 ${props.className ?? ''}`}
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
      className={`ui-input min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20 ${props.className ?? ''}`}
    />
  )
})

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="ui-field-label mb-1 block text-sm font-medium text-text">{label}</span>
      {children}
    </label>
  )
}

export function Spinner({ label }: { label?: string }) {
  const { t } = useLang()
  return (
    <div className="flex items-center justify-center gap-3 py-12 text-muted">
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
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

export function EmptyState({ message }: { message?: string }) {
  const { t } = useLang()
  return (
    <div className="py-12 text-center text-sm text-faint">{message ?? t.empty}</div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang()
  return (
    <div className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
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
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-text">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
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
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold text-text ltr" dir="ltr">
        {value}
      </p>
      {sub && <p className="mt-1 text-xs text-faint">{sub}</p>}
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
    <div className="flex items-center justify-between px-4 py-3 text-sm text-muted">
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
