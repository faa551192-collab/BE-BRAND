import { useRef, useState, type ReactNode, type PointerEvent as RPE, type TouchEvent as RTE } from 'react'
import { RefreshCw } from 'lucide-react'
import { useLang } from '../lib/i18n'

/** Batch F Wave 2a (F3/F3b): shared micro-interaction primitives.
 *  All durations/easings come from motion tokens in design/tokens.css
 *  (--bb-dur-150/250/350, --bb-ease-enter/exit); transform/opacity only.
 *  prefers-reduced-motion is a global kill-switch in index.css. */

/** Haptic tap for destructive actions. Android-only enhancement:
 *  silently no-ops where navigator.vibrate is absent (iOS/desktop),
 *  the interaction itself never depends on it. */
export function haptic(ms = 10): void {
  try { navigator.vibrate?.(ms) } catch { /* unsupported — silent */ }
}

/** Inline button spinner (loading state inside the button itself). */
export function Spinner({ label }: { label?: string }) {
  return <span role="status" aria-label={label ?? 'loading'} className="micro-spinner" aria-hidden={label ? undefined : true}/>
}

/** Success checkmark: stroke draws in + one green pulse ring.
 *  Semantic success colour only, always beside text (never alone). */
export function SuccessCheck({ size = 32 }: { size?: number }) {
  return <span aria-hidden className="micro-success" style={{ width: size, height: size }}>
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none">
      <circle className="micro-success-ring" cx="16" cy="16" r="14" strokeWidth="2.5"/>
      <path className="micro-success-check" d="M10 16.5 14.2 20.5 22 11.5" strokeWidth="3"
        strokeLinecap="round" strokeLinejoin="round"/>
    </svg></span>
}

/** Error shake wrapper: replays the 3px×2 shake + red halo whenever
 *  `signal` changes to a truthy value (e.g. a new error message). */
export function Shake({ signal, children }: { signal: unknown; children: ReactNode }) {
  return <div key={String(signal ?? '')} className={signal ? 'micro-shake' : undefined}>{children}</div>
}

/** Swipe row action, RTL-mirrored: dragging toward inline-start
 *  reveals the action at inline-end (in RTL that is a leftward drag
 *  revealing on the left; in LTR rightward revealing on the right).
 *  The same action stays reachable by tap/keyboard via the row's own
 *  controls — swipe is an accelerator, never the only path. */
export function SwipeRow({ actionLabel, onAction, children }: {
  actionLabel: string; onAction: () => void; children: ReactNode }) {
  const { tx } = useLang()
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
  const sign = rtl ? -1 : 1 // drag direction that reveals the action
  const REVEAL = 88
  const down = (e: RPE) => { start.current = { x: e.clientX, y: e.clientY }; setDragging(true) }
  const move = (e: RPE) => {
    if (!start.current) return
    const raw = (e.clientX - start.current.x) * sign
    if (Math.abs(e.clientY - start.current.y) > 24 && raw < 12) { start.current = null; setDx(0); return }
    setDx(Math.max(0, Math.min(REVEAL, raw)))
  }
  const up = () => { start.current = null; setDragging(false); setDx(d => (d > REVEAL / 2 ? REVEAL : 0)) }
  return <div className="swipe-row">
    <button type="button" tabIndex={dx > 0 ? 0 : -1} aria-hidden={dx === 0}
      className="swipe-row-action" onClick={() => { setDx(0); onAction() }}>
      {tx(actionLabel)}</button>
    <div className="swipe-row-body" data-swipe-open={dx > 0 || undefined}
      style={{ transform: `translateX(${dx * sign}px)`, transition: dragging ? 'none' : undefined }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {children}</div>
  </div>
}

/** Pull-to-refresh: touch pull at scroll top past threshold triggers
 *  onRefresh with a spinner indicator. No-op on desktop (reload
 *  buttons remain); reduced-motion keeps the indicator static. */
export function PullToRefresh({ onRefresh, children }: {
  onRefresh: () => void | Promise<void>; children: ReactNode }) {
  const { tx } = useLang()
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef<number | null>(null)
  const THRESHOLD = 72
  const start = (e: RTE) => { if (window.scrollY <= 0 && !refreshing) startY.current = e.touches[0].clientY }
  const move = (e: RTE) => {
    if (startY.current === null) return
    const d = e.touches[0].clientY - startY.current
    setPull(d > 0 ? Math.min(THRESHOLD + 24, d * 0.55) : 0)
  }
  const end = async () => {
    const go = pull >= THRESHOLD * 0.8
    startY.current = null; setPull(0)
    if (!go) return
    setRefreshing(true)
    try { await onRefresh() } finally { setRefreshing(false) }
  }
  const shown = refreshing ? 44 : pull
  return <div onTouchStart={start} onTouchMove={move} onTouchEnd={() => void end()}>
    <div aria-hidden={!refreshing} role="status" aria-label={refreshing ? tx('جارٍ التحديث…') : undefined}
      className="ptr-indicator" style={{ height: shown, opacity: shown > 8 ? 1 : 0 }}>
      {refreshing ? <Spinner/> : <RefreshCw size={20} strokeWidth={1.5} aria-hidden
        style={{ transform: `rotate(${Math.min(180, pull * 3)}deg)` }}/>}
    </div>
    {children}
  </div>
}
