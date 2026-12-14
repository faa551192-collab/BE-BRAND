import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../lib/utils'

/**
 * DataTable (Phase D, designer review P0): the ONE table shell —
 * sticky header, sticky identity column, strong row dividers and
 * edge scroll shadows, instead of hand-written overflow-x-auto
 * wrappers where a 540-600px table on a 360px phone scrolled with
 * no fixed name column, no fixed header and no hint that more
 * columns hide off-screen.
 *
 * Callers keep owning their <thead>/<tbody> markup (sorting,
 * row actions, expanded rows differ per page); this shell owns
 * scrolling behaviour only. Sticky/shadow styling lives in
 * index.css (.bb-datatable*), driven by the data attributes set
 * here from the real scroll position.
 */
export function DataTable({
  children,
  label,
  minWidthClassName = 'min-w-[40rem]',
  stickyColumn = 1,
  maxHeightClassName = 'max-h-[70dvh]',
  className = '',
}: {
  children: ReactNode
  /** Accessible name for the scrollable region. */
  label: string
  /** Table min-width utility; the table scrolls below it. */
  minWidthClassName?: string
  /** 1-based identity column kept visible while scrolling
   *  sideways (Students: 2, after the select checkbox). */
  stickyColumn?: 1 | 2
  /** Vertical cap so the sticky header has something to stick
   *  within; pass '' inside dialogs (the dialog already scrolls). */
  maxHeightClassName?: string
  className?: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })

  const measure = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    // RTL containers report scrollLeft as 0..-max in Chromium and
    // max..0 in some engines; the travelled distance is what the
    // shadows need, and it is direction-agnostic.
    const travelled = Math.min(Math.abs(el.scrollLeft), Math.max(max, 0))
    setEdges({ start: travelled > 4, end: max - travelled > 4 })
  }, [])

  useEffect(() => {
    measure()
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, children])

  return (
    <div
      className={cn('bb-datatable relative overflow-clip', `bb-datatable-sticky-${stickyColumn}`, className)}
      data-can-scroll-start={edges.start}
      data-can-scroll-end={edges.end}
    >
      <div
        ref={scrollRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={measure}
        className={cn('bb-datatable-scroll', maxHeightClassName)}
      >
        <table className={cn('w-full text-sm', minWidthClassName)}>{children}</table>
      </div>
      <span aria-hidden="true" className="bb-datatable-shadow bb-datatable-shadow-start" />
      <span aria-hidden="true" className="bb-datatable-shadow bb-datatable-shadow-end" />
    </div>
  )
}
