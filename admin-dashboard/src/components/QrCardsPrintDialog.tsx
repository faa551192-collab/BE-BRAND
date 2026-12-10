// Print all QR cards for a group (Phase 19) — one printable sheet
// per student (name, code, QR). Students without a code are listed
// as skipped (the backend answers 422 for them, so their card is
// fetched only when a code exists). Each card is its own
// .qr-card page (page-break-after in print CSS).
import { useCallback, useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, EmptyState, ErrorBox, Spinner } from './ui'
import { api, qs } from '../lib/api'
import { fmt, useLang } from '../lib/i18n'
import { getStudentQr, type StudentQr } from '../lib/phase19'
import type { Page, Student } from '../lib/types'

export default function QrCardsPrintDialog({
  orgId,
  groupId,
  groupName,
  onClose,
}: {
  orgId: string
  groupId: string
  groupName: string
  onClose: () => void
}) {
  const { t } = useLang()
  const [cards, setCards] = useState<StudentQr[]>([])
  const [skipped, setSkipped] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const students = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, group_id: groupId, per_page: 100 })}`,
      )
      const loaded: StudentQr[] = []
      let noCode = 0
      for (const s of students.items) {
        if (!s.code) {
          noCode += 1
          continue
        }
        try {
          loaded.push(await getStudentQr(orgId, s.id))
        } catch {
          // One bad card must not hide the rest of the group.
          noCode += 1
        }
      }
      setCards(loaded)
      setSkipped(noCode)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupId])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{fmt(t.printQrCardsTitle, { group: groupName })}</DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : cards.length === 0 ? (
          <EmptyState message={t.qrNoCode} />
        ) : (
          <>
            <p className="text-sm text-muted">{t.qrCardsPrintHint}</p>
            {skipped > 0 && (
              <p className="text-sm text-muted">
                {fmt(t.studentsWithoutCode, { count: skipped })}
              </p>
            )}
            <div className="print-sheet space-y-4">
              {cards.map((qr) => (
                <div
                  key={qr.student_id}
                  className="qr-card mx-auto w-fit rounded-2xl border border-border bg-white p-6 text-center text-black"
                >
                  <p className="text-sm font-bold tracking-wide text-black">BE BRAND</p>
                  <p className="mt-1 text-xl font-extrabold text-black">{qr.full_name}</p>
                  <p className="text-sm text-black/70">{groupName}</p>
                  <div
                    className="mx-auto mt-3 w-56 [&_svg]:h-auto [&_svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: qr.qr_svg }}
                  />
                  <p className="mt-3 text-2xl font-black tracking-widest text-black ltr" dir="ltr">
                    #{qr.code}
                  </p>
                  <p className="mt-1 text-xs text-black/60">{t.qrCardScanHint}</p>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> {t.printBtn}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
