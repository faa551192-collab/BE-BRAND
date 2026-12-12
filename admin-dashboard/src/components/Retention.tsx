/**
 * Retention (owner spec Dec 12):
 * - GroupDeleteDialog: deleting a group deletes it WITH ALL its
 *   details. Owner-only (the button is hidden for everyone else and
 *   the API enforces it), typed exact-name confirmation, explicit
 *   warning of what goes and what survives.
 * - HomeworkMonthBar: browse a group's homework by month with the
 *   honest state per month (open / closed / archived) and a manual
 *   close action for staff. Closed/archived months accept no
 *   submissions or edits (enforced server-side).
 */
import { useCallback, useEffect, useState } from 'react'
import { Archive, Lock, LockOpen } from 'lucide-react'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import type { HomeworkMonth } from '../lib/types'
import { Button, Input } from './ui'
import { ConfirmDialog } from './ConfirmDialog'
import { toast } from 'sonner'

export function GroupDeleteDialog({
  open,
  onOpenChange,
  orgId,
  groupId,
  groupName,
  onDeleted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  groupId: string
  groupName: string
  onDeleted: () => void | Promise<void>
}) {
  const { t } = useLang()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setTyped('')
  }, [open ])
  const matches = typed.trim() === groupName
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.deleteGroupConfirm}
      description={t.deleteGroupWarning}
      confirmLabel={t.deleteGroup}
      destructive
      busy={busy || !matches}
      onConfirm={async () => {
        setBusy(true)
        try {
          await api(`/groups/${groupId}${qs({ organization_id: orgId })}`, {
            method: 'DELETE',
            body: { confirm_name: typed.trim() },
          })
          onOpenChange(false)
          await onDeleted()
        } catch (err) {
          toast.error(
            err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      <label className="block text-sm">
        <span className="mb-1.5 block font-medium">
          {fmt(t.deleteGroupTypeName, { name: groupName })}
        </span>
        <Input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          aria-label={fmt(t.deleteGroupTypeName, { name: groupName })}
          className="min-h-12"
        />
      </label>
    </ConfirmDialog>
  )
}

const STATE_ICON = {
  open: LockOpen,
  closed: Lock,
  archived: Archive,
} as const

export function HomeworkMonthBar({
  orgId,
  groupId,
  selectedMonth,
  onSelectMonth,
  canClose,
}: {
  orgId: string
  groupId: string
  selectedMonth: string
  onSelectMonth: (month: string) => void
  canClose: boolean
}) {
  const { t } = useLang()
  const [months, setMonths] = useState<HomeworkMonth[]>([])
  const [confirmClose, setConfirmClose] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const rows = await api<HomeworkMonth[]>(
        `/homework/months${qs({ organization_id: orgId, group_id: groupId })}`,
      )
      setMonths(rows)
    } catch {
      setMonths([])
    }
  }, [orgId, groupId])

  useEffect(() => {
    void load()
  }, [load])

  if (months.length === 0) return null
  const stateLabel = {
    open: t.homeworkMonthOpen,
    closed: t.homeworkMonthClosed,
    archived: t.homeworkMonthArchived,
  } as const
  const selected = months.find((m) => m.month === selectedMonth)

  return (
    <div className="mb-4">
      <div className="mb-2 text-sm font-medium">{t.homeworkMonths}</div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={selectedMonth === '' ? 'primary' : 'secondary'}
          className="min-h-12"
          onClick={() => onSelectMonth('')}
        >
          {t.homeworkMonthAll}
        </Button>
        {months.map((m) => {
          const Icon = STATE_ICON[m.state]
          return (
            <Button
              key={m.month}
              type="button"
              variant={selectedMonth === m.month ? 'primary' : 'secondary'}
              className="min-h-12"
              onClick={() => onSelectMonth(m.month)}
              aria-pressed={selectedMonth === m.month}
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span dir="ltr">{m.month}</span>
              <span className="opacity-80">
                {stateLabel[m.state]} ·{' '}
                {fmt(t.homeworkMonthCount, { count: m.homework_count })}
              </span>
            </Button>
          )
        })}
        {canClose && selected?.state === 'open' && (
          <Button
            type="button"
            variant="secondary"
            className="min-h-12"
            disabled={busy}
            onClick={() => setConfirmClose(selected.month)}
          >
            <Lock className="h-4 w-4" aria-hidden />
            {t.homeworkMonthClose}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmClose !== null}
        onOpenChange={(v) => !v && setConfirmClose(null)}
        title={
          confirmClose
            ? fmt(t.homeworkMonthCloseConfirm, { month: confirmClose })
            : ''
        }
        busy={busy}
        onConfirm={async () => {
          if (!confirmClose) return
          setBusy(true)
          try {
            await api(`/homework/months/close${qs({ organization_id: orgId })}`, {
              method: 'POST',
              body: { group_id: groupId, month: confirmClose },
            })
            setConfirmClose(null)
            await load()
          } catch (err) {
            toast.error(
              err instanceof Error
                ? apiErrorLabel(t, err.message)
                : t.unknownError,
            )
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}
