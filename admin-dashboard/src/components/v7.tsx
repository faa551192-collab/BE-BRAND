import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'

/**
 * v7 design system (owner-approved Dec 15 — design-images-v7):
 * restraint is the luxury. Flat color, ONE giant hero per screen,
 * hairlines instead of cards, quiet text nav with a dot, one clear
 * action. Motion (Motion library, lazy with each role home chunk)
 * explains hierarchy: staggered rise, hero count-up, ring draw,
 * press feedback. Every animation ends at the approved still image;
 * prefers-reduced-motion renders the final state immediately.
 */

export function Rise({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode
  delay?: number
  className?: string
}) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 26 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}

/** Giant hero number that counts up once, then rests (tabular, LTR). */
export function CountUp({
  value,
  format,
  className,
}: {
  value: number
  format?: (n: number) => string
  className?: string
}) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(reduce ? value : 0)
  const started = useRef(false)
  useEffect(() => {
    if (reduce || started.current) {
      setShown(value)
      return
    }
    started.current = true
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 1300)
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, reduce])
  return (
    <span className={className} dir="ltr" style={{ fontVariantNumeric: 'tabular-nums' }}>
      {format ? format(shown) : shown.toLocaleString('en-US')}
    </span>
  )
}

/** Hairline row — the v7 list atom (no card, no shadow). */
export function HairRow({
  title,
  sub,
  end,
  delay = 0,
}: {
  title: ReactNode
  sub?: ReactNode
  end?: ReactNode
  delay?: number
}) {
  return (
    <Rise delay={delay}>
      <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[var(--v7-line)] py-4">
        <div>
          <div className="font-bold text-[var(--v7-ink)]">{title}</div>
          {sub ? <div className="mt-0.5 text-sm text-[var(--v7-mut)]">{sub}</div> : null}
        </div>
        {end ? <div className="font-black text-[var(--v7-ink)]">{end}</div> : null}
      </div>
    </Rise>
  )
}

/** The one action: full-width ink pill, press feedback, 56px target. */
export function V7Cta({
  children,
  onClick,
  tone = 'ink',
}: {
  children: ReactNode
  onClick?: () => void
  tone?: 'ink' | 'green' | 'yellow' | 'orange'
}) {
  const reduce = useReducedMotion()
  const tones = {
    ink: 'bg-[var(--v7-ink)] text-white',
    green: 'bg-[var(--v7-grn)] text-white',
    yellow: 'bg-[var(--v7-yel)] text-[var(--v7-ink)]',
    orange: 'bg-[var(--v7-org)] text-white',
  } as const
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={reduce ? undefined : { scale: 0.955 }}
      transition={{ type: 'spring', stiffness: 500, damping: 28 }}
      className={`block min-h-14 w-full rounded-full px-6 py-4 text-center text-[17px] font-extrabold ${tones[tone]}`}
    >
      {children}
    </motion.button>
  )
}

/** Attendance ring that draws itself (parent world). pct 0..100. */
export function Ring({
  pct,
  label,
  tone = 'var(--v7-org)',
  track = 'var(--v7-track)',
  inner = 'var(--v7-cream)',
}: {
  pct: number
  label: string
  tone?: string
  track?: string
  inner?: string
}) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(reduce ? pct : 0)
  useEffect(() => {
    if (reduce) {
      setShown(pct)
      return
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 1500)
      setShown(pct * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [pct, reduce])
  return (
    <div
      role="img"
      aria-label={`${label} ${Math.round(pct)}%`}
      className="mx-auto grid h-49 w-49 place-items-center rounded-full"
      style={{
        width: 196,
        height: 196,
        background: `conic-gradient(${tone} 0 ${shown}%, ${track} ${shown}% 100%)`,
      }}
    >
      <div
        className="grid place-items-center rounded-full text-center"
        style={{ width: 158, height: 158, background: inner }}
      >
        <span>
          <b dir="ltr" className="block text-[40px] font-black leading-none text-[var(--v7-ink)]">
            {Math.round(shown)}%
          </b>
          <small className="text-[13px] text-[var(--v7-mut)]">{label}</small>
        </span>
      </div>
    </div>
  )
}

/** Week segments that fill one by one (student streak world). */
export function WeekSegments({ done, total = 7 }: { done: number; total?: number }) {
  const reduce = useReducedMotion()
  return (
    <div className="flex justify-center gap-2" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <motion.i
          key={i}
          className="block h-2.5 w-9.5 rounded-full"
          style={{ width: 38, background: i < done ? 'var(--v7-yel)' : 'var(--v7-seg-off)' }}
          initial={reduce ? false : { opacity: 0.25, scaleX: 0.3 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ duration: 0.45, delay: 0.9 + i * 0.16, ease: [0.22, 1.2, 0.36, 1] }}
        />
      ))}
    </div>
  )
}
