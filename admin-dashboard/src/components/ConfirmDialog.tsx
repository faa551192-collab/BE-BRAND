/**
 * ConfirmDialog (internals wave I1) — the ONE confirmation surface,
 * replacing the browser's native confirm (unstyled, untranslated
 * buttons, outside the brand). Built on the Radix Dialog wrapper:
 * focus trap, Escape/overlay close, Arabic labels, >=48px buttons.
 *
 * Usage (controlled):
 *   const [confirming, setConfirming] = useState(false)
 *   <ConfirmDialog open={confirming} onOpenChange={setConfirming}
 *     title={t.deleteNoteConfirm} destructive busy={busy}
 *     onConfirm={async () => { await remove(); setConfirming(false) }} />
 * onConfirm may be async; the dialog stays open (buttons disabled)
 * until it settles, and the caller closes it on success so a failed
 * action keeps its context. Pages adopt the same component.
 */
import { useState, type ReactNode } from 'react'
import { useLang } from '../lib/i18n'
import { Button } from './ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  onConfirm,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  /** Red confirm button for delete/archive-style actions. */
  destructive?: boolean
  busy?: boolean
  onConfirm: () => void | Promise<void>
  children?: ReactNode
}) {
  const { t } = useLang()
  const [running, setRunning] = useState(false)
  const disabled = busy || running

  const confirm = async () => {
    setRunning(true)
    try {
      await onConfirm()
    } finally {
      setRunning(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !disabled && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          {/* leading-7: Arabic glyphs clip under leading-none;
              pe-12 keeps the title clear of the absolute close (X)
              button at the inline-end edge. */}
          <DialogTitle className="leading-7 pe-12">{title}</DialogTitle>
          {description && (
            <DialogDescription className="leading-6">{description}</DialogDescription>
          )}
        </DialogHeader>
        {children}
        <div className="flex flex-wrap gap-2.5">
          <Button
            type="button"
            variant={destructive ? 'danger' : 'primary'}
            loading={disabled}
            disabled={disabled}
            onClick={() => void confirm()}
            className="flex-1"
          >
            {confirmLabel ?? t.confirmDefault}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => onOpenChange(false)}
            className="flex-1"
          >
            {cancelLabel ?? t.cancel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
