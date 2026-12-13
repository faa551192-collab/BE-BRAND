/**
 * StudentPicker — searchable, server-side student selection.
 *
 * Scale rule (3,000-student org): NEVER fetch-all students into a
 * <select>. The old fetchAllPages picker cost 40 capped requests
 * (silently truncating at 2,000 students) and mounted 3,000
 * <option> nodes. This picker asks the backend instead:
 * GET /students?q=<name-or-code>&per_page=20, debounced 300ms,
 * fetched only while the dropdown is open — one request per
 * settled keystroke burst, at most 20 rows in the DOM.
 *
 * Contract: `value` is the selected student id ('' = none).
 * Typing invalidates a previous selection (onChange('', null)) so
 * a form can never submit a student whose name was edited away.
 * `excludeIds` hides already-chosen/enrolled students from the
 * 20-row page (bulk-add / general-exam marks).
 */
import { useEffect, useId, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { fmt, gradeLabel, useLang } from '../lib/i18n'
import { useStudentSearch } from '../lib/queries-students'
import type { Student } from '../lib/types'
import { cn } from '../lib/utils'

export function StudentPicker({
  orgId,
  value,
  onChange,
  placeholder,
  ariaLabel,
  excludeIds,
  disabled = false,
  className = '',
}: {
  orgId: string | undefined
  value: string
  onChange: (studentId: string, student: Student | null) => void
  placeholder?: string
  ariaLabel?: string
  excludeIds?: ReadonlySet<string>
  disabled?: boolean
  className?: string
}) {
  const { t } = useLang()
  const listId = useId()
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const focusedRef = useRef(false)

  // Debounce: one request per settled burst, not per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setTerm(text.trim()), 300)
    return () => clearTimeout(id)
  }, [text])

  // External reset (form reset after save, enroll success) clears
  // the visible name too — but never while the teacher is typing.
  useEffect(() => {
    if (!value && !focusedRef.current) {
      setText('')
      setTerm('')
    }
  }, [value])

  const searchQ = useStudentSearch(orgId, term, open && !disabled)
  const all = searchQ.data?.items ?? []
  const items = excludeIds ? all.filter((s) => !excludeIds.has(s.id)) : all
  const total = searchQ.data?.total ?? 0

  const pick = (s: Student) => {
    onChange(s.id, s)
    setText(`${s.full_name} · ${gradeLabel(t, s.grade_level)}`)
    setOpen(false)
  }

  return (
    <div
      className={cn('relative', className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          focusedRef.current = false
          setOpen(false)
          // Unselected free text is not a student: snap back so the
          // field never LOOKS filled while the value is empty.
          if (!value) setText('')
        }
      }}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-faint"
      />
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel ?? placeholder ?? t.pickStudent}
        value={text}
        disabled={disabled}
        placeholder={placeholder ?? t.studentSearchPlaceholder}
        autoComplete="off"
        onFocus={(e) => {
          focusedRef.current = true
          setOpen(true)
          setHighlight(0)
          // Re-opening a filled picker shows the first page again,
          // not a search for the selected label itself.
          if (value) {
            setTerm('')
            e.target.select()
          }
        }}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          setHighlight(0)
          if (value) onChange('', null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setHighlight((h) => Math.min(h + 1, Math.max(items.length - 1, 0)))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHighlight((h) => Math.max(h - 1, 0))
          } else if (e.key === 'Enter' && open && items[highlight]) {
            // Picking with Enter must not submit the parent form.
            e.preventDefault()
            pick(items[highlight])
          }
        }}
        className="ui-input bb-pill-input min-h-12 w-full border border-border bg-surface py-2.5 pe-12 ps-12 text-base leading-6 text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
      />
      {(value || text) && !disabled && (
        <button
          type="button"
          aria-label={t.studentSearchClear}
          onClick={() => {
            onChange('', null)
            setText('')
            setTerm('')
          }}
          className="absolute end-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-muted"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      )}
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-3xl border border-border bg-surface shadow-lg">
          {searchQ.isPending ? (
            <p role="status" className="px-5 py-4 text-sm text-muted">
              {t.loading}
            </p>
          ) : searchQ.isError ? (
            <button
              type="button"
              onClick={() => void searchQ.refetch()}
              className="min-h-12 w-full px-5 py-3 text-start text-sm font-medium text-danger"
            >
              {t.unknownError}
            </button>
          ) : items.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">
              {term ? t.studentSearchNoResults : t.studentSearchHint}
            </p>
          ) : (
            <>
              <ul id={listId} role="listbox" className="max-h-80 overflow-y-auto py-2">
                {items.map((s, i) => (
                  <li key={s.id} role="option" aria-selected={s.id === value}>
                    <button
                      type="button"
                      onMouseEnter={() => setHighlight(i)}
                      onClick={() => pick(s)}
                      className={cn(
                        'flex min-h-12 w-full items-center justify-between gap-3 px-5 py-2 text-start text-sm text-text',
                        i === highlight && 'bg-surface-muted',
                      )}
                    >
                      <span className="min-w-0 truncate font-medium">{s.full_name}</span>
                      <span className="shrink-0 text-xs text-muted">
                        {gradeLabel(t, s.grade_level)}
                        {s.code ? (
                          <>
                            {' · '}
                            <bdi dir="ltr">{s.code}</bdi>
                          </>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {total > all.length && (
                <p className="border-t border-border px-5 py-2.5 text-xs text-faint">
                  {fmt(t.studentSearchMore, { count: total })}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
