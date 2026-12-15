/**
 * Command palette (Phase H3) — Ctrl/Cmd+K quick navigation.
 *
 * "Command palette" = the search box power users open with a keyboard
 * shortcut to jump anywhere without touching the sidebar. Items are the
 * same navigation destinations as the sidebar, filtered by the same
 * role rules. Arrow keys move, Enter opens, Esc closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { NAV, navLabel, navVisible, useNavCtx } from '../lib/nav'
import { cn } from '../lib/utils'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from './ui/dialog'

export interface PaletteItem {
  label: string
  path: string
}

// Phase 1: destinations come from the shared nav definition
// (lib/nav) — the same items, labels and role rules as the drawer
// and dock. Notifications is the one extra: it lives behind the
// header bell, not in the nav, but search should still find it.
export function useCommandPaletteItems(): PaletteItem[] {
  const ctx = useNavCtx()
  const { t } = useLang()
  return useMemo(() => {
    const items = NAV.filter((item) => navVisible(item, ctx)).map((item) => ({
      label: navLabel(item, ctx, t),
      path: item.to,
    }))
    // Super admin with no org: notifications are org-scoped (the
    // bell is hidden for them too) — don't offer the dead end.
    if (!ctx.superNoOrg) {
      const profileAt = items.findIndex((i) => i.path === '/profile')
      items.splice(profileAt === -1 ? items.length : profileAt, 0, {
        label: t.notifications,
        path: '/notifications',
      })
    }
    return items
  }, [ctx, t])
}

export default function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const { t } = useLang()
  const { isStudent, isParent } = useAuth()
  // Step 5: raw paths (/, /reports) are internal leaks for
  // student/parent — staff keep them as a power-user hint.
  const showPaths = !isStudent && !isParent
  const items = useCommandPaletteItems()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const q = query.trim()
    if (!q) return items
    return items.filter((i) => i.label.includes(q) || i.path.includes(q.toLowerCase()))
  }, [items, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      inputRef.current?.focus()
    }
  }, [open ])

  useEffect(() => {
    if (active >= filtered.length) setActive(Math.max(0, filtered.length - 1))
  }, [active, filtered.length])

  const go = (item: PaletteItem) => {
    onClose()
    navigate(item.path)
  }

  // Phase H4: the overlay is a Radix Dialog now — focus trap, Escape
  // to close, and proper dialog roles come free; the palette keeps its
  // own arrow/Enter navigation inside the input.
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className="top-[15vh] max-w-lg gap-0 p-0">
        <DialogTitle className="sr-only">{t.quickSearchTitle}</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="h-5 w-5 shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, filtered.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter' && filtered[active]) {
                go(filtered[active])
              }
            }}
            placeholder={t.searchPageHint}
            className="min-h-12 w-full bg-transparent text-sm text-text outline-none placeholder:text-faint"
            aria-label={t.searchPage}
          />
          <kbd className="shrink-0 rounded-md border border-border bg-surface-muted px-1.5 py-0.5 text-[10px] text-muted">
            Esc
          </kbd>
        </div>
        {filtered.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted">{t.noMatchingResults}</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto p-2">
            {filtered.map((item, i) => (
              <li key={item.path}>
                <button
                  type="button"
                  onClick={() => go(item)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-start text-sm',
                    i === active
                      ? 'bg-accent-soft font-semibold text-accent-soft-text'
                      : 'text-text',
                  )}
                >
                  <span>{item.label}</span>
                  {showPaths && (
                    <span className="text-xs text-faint" dir="ltr">
                      {item.path}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-border px-4 py-2 text-[11px] text-faint">
          {t.commandPaletteHint}
        </p>
      </DialogContent>
    </Dialog>
  )
}
