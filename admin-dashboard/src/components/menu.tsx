// F5b progressive disclosure (Wave 2b W2.4): secondary actions live
// in a "..." menu. Keyboard: Enter/Space/ArrowDown opens, arrows
// move, Home/End jump, Escape closes and returns focus, Tab closes.
import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { useLang } from '../lib/i18n'

export interface MenuItem { label: string; onSelect: () => void; danger?: boolean }

export function OverflowMenu({ items, label }: { items: MenuItem[]; label?: string }) {
  const { tx } = useLang()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const btnRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const rootRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    itemRefs.current[active]?.focus()
  }, [open, active])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  if (!items.length) return null
  const close = (refocus = true) => { setOpen(false); if (refocus) btnRef.current?.focus() }
  return <span ref={rootRef} className="relative inline-block flex-none">
    <button ref={btnRef} type="button" className="chip min-h-12 min-w-12 justify-center flex-none"
      aria-haspopup="menu" aria-expanded={open}
      aria-label={label ?? tx('إجراءات إضافية')}
      onClick={() => { setActive(0); setOpen(v => !v) }}
      onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault(); setActive(0); setOpen(true)
        }
      }}>
      <MoreHorizontal size={20} strokeWidth={1.5} aria-hidden/>
    </button>
    {open && <span role="menu" aria-label={label ?? tx('إجراءات إضافية')}
      className="menu-pop absolute end-0 top-[calc(100%+8px)] z-40 grid min-w-52 gap-1 p-2"
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); close() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % items.length) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + items.length) % items.length) }
        else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
        else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1) }
        else if (e.key === 'Tab') close(false)
      }}>
      {items.map((it, i) => <button key={it.label} type="button" role="menuitem"
        ref={el => { itemRefs.current[i] = el }}
        tabIndex={i === active ? 0 : -1}
        className={`menu-item ${it.danger ? 'menu-item-danger' : ''}`}
        onMouseEnter={() => setActive(i)}
        onClick={() => { close(); it.onSelect() }}>
        {tx(it.label)}
      </button>)}
    </span>}
  </span>
}
