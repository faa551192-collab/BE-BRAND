import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../lib/i18n'

/**
 * Cocktail v8 (owner-approved Dec 15): white background, giant title
 * with one orange word, ONE purple perforated ticket (island +
 * ticket + ring), one orange CTA, lavender today card, black capsule
 * dock (CSS). Every number passed in is real API data — this
 * component never invents a value; callers pass null for "not
 * available" and the ticket shows an honest dash.
 */

export function useOnline(): boolean {
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine,
  )
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export function CocktailTitle({
  roleChip,
  titleLead,
  titleAccent,
  subtitle,
}: {
  roleChip: string
  titleLead: string
  titleAccent: string
  subtitle: string
}) {
  const online = useOnline()
  const { t } = useLang()
  return (
    <header className="bb-cocktail-head">
      <div className="flex items-center justify-between gap-3">
        <span className="bb-cocktail-brand" dir="ltr">
          BE<span aria-hidden>•</span>BRAND
        </span>
        <span className="bb-cocktail-chip">{roleChip}</span>
      </div>
      <h1 className="bb-cocktail-title">
        {titleLead} <span className="bb-cocktail-accent">{titleAccent}</span>
      </h1>
      <p className="bb-cocktail-sub">{subtitle}</p>
      {!online && (
        <p role="status" className="bb-cocktail-offline">
          {t.offlineNow}
        </p>
      )}
    </header>
  )
}

/** Progress ring (direction C) — pure SVG, no library, reduced-motion safe. */
export function CocktailRing({
  pct,
  center,
  caption,
  tone = 'orange',
}: {
  /** 0–100, or null when the ratio is not knowable (empty state). */
  pct: number | null
  center: string
  caption: string
  tone?: 'orange' | 'green' | 'red'
}) {
  const r = 34
  const c = 2 * Math.PI * r
  const filled = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  return (
    <div className="bb-cocktail-ring" role="img" aria-label={`${center} — ${caption}`}>
      <svg viewBox="0 0 84 84" aria-hidden>
        <circle cx="42" cy="42" r={r} className="bb-cocktail-ring-track" />
        <circle
          cx="42"
          cy="42"
          r={r}
          className={`bb-cocktail-ring-fill bb-cocktail-ring-${tone}`}
          strokeDasharray={`${(filled / 100) * c} ${c}`}
          transform="rotate(-90 42 42)"
        />
      </svg>
      <div className="bb-cocktail-ring-center">
        <strong>{center}</strong>
        <span>{caption}</span>
      </div>
    </div>
  )
}

export interface TicketStat {
  value: ReactNode
  label: string
}

export function CocktailTicket({
  label,
  bigValue,
  bigUnit,
  ring,
  stats,
  ariaLabel,
}: {
  label: string
  bigValue: ReactNode
  bigUnit?: string
  ring: ReactNode
  stats: [TicketStat, TicketStat, TicketStat]
  ariaLabel: string
}) {
  return (
    <section aria-label={ariaLabel} className="bb-cocktail-ticket">
      <div className="bb-cocktail-ticket-top">
        {ring}
        <div className="min-w-0">
          <p className="bb-cocktail-ticket-label">{label}</p>
          <p className="bb-cocktail-ticket-big">
            <bdi>{bigValue}</bdi>
            {bigUnit ? <span className="bb-cocktail-ticket-unit">{bigUnit}</span> : null}
          </p>
        </div>
      </div>
      <div className="bb-cocktail-perf" aria-hidden>
        <span className="bb-cocktail-notch bb-cocktail-notch-start" />
        <span className="bb-cocktail-notch bb-cocktail-notch-end" />
      </div>
      <dl className="bb-cocktail-ticket-stats">
        {stats.map((s) => (
          <div key={s.label}>
            <dd>
              <bdi>{s.value}</bdi>
            </dd>
            <dt>{s.label}</dt>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function CocktailCta({
  to,
  href,
  children,
}: {
  to?: string
  href?: string
  children: ReactNode
}) {
  if (href) {
    return (
      <a href={href} className="bb-cocktail-cta">
        {children}
      </a>
    )
  }
  return (
    <Link to={to ?? '/'} className="bb-cocktail-cta">
      {children}
    </Link>
  )
}

/** Lavender today card (direction C glass, light) with segmented bars. */
export function CocktailToday({
  title,
  sub,
  segments,
}: {
  title: string
  sub: string
  /** filled/total segment counts from real recorded groups */
  segments: { filled: number; total: number }
}) {
  const total = Math.max(0, Math.min(segments.total, 12))
  return (
    <section aria-label={title} className="bb-cocktail-today">
      <h2>{title}</h2>
      <p>{sub}</p>
      {total > 0 && (
        <div className="bb-cocktail-segs" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={i < segments.filled ? 'is-filled' : undefined} />
          ))}
        </div>
      )}
    </section>
  )
}
