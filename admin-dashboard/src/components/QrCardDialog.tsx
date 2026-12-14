// Per-student QR attendance card (Phase 19) — GET /students/{id}/qr
// returns a printable SVG (white background). The Print button calls
// window.print(); the @media print rules in index.css hide everything
// except .print-sheet, so only the card prints, black on white.
import { useCallback, useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, ErrorBox, Spinner } from './ui'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { safeQrSvg } from '../lib/qrSvg'
import { getStudentQr, type StudentQr } from '../lib/phase19'
import { SURFACE_HEX } from '../lib/tokenColors'
import {
  ensureContrast,
  orgColors,
  useCurrentOrgIdentity,
} from '../lib/whiteLabel'
import { OrgMark } from './OrgIdentityMark'

export default function QrCardDialog({
  orgId,
  studentId,
  studentName,
  groupName,
  onClose,
}: {
  orgId: string
  studentId: string
  studentName: string | null
  groupName?: string | null
  onClose: () => void
}) {
  const { t } = useLang()
  const [qr, setQr] = useState<StudentQr | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Phase 22B: the card wears the org's own identity. Dec 14:
  // unknown identity falls back neutral, never to the platform
  // brand, and a missing logo shows the org initial disc.
  const { identity } = useCurrentOrgIdentity(orgId)
  const colors = orgColors(identity)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setQr(await getStudentQr(orgId, studentId))
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, studentId, t])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t.qrCardTitle} — {qr?.full_name ?? studentName ?? '—'}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : qr ? (
          <>
            {/* Printable card: the SVG comes from the backend (trusted,
                server-generated), so dangerouslySetInnerHTML is the
                intended render path — same as an <img src>. */}
            <div className="print-sheet qr-card mx-auto w-fit rounded-2xl border border-border bg-white p-6 text-center text-black">
              <div className="flex items-center justify-center gap-2">
                <OrgMark identity={identity} variant="logo" className="h-8 w-8 text-sm" />
                <p
                  className="text-sm font-bold tracking-wide"
                  style={{
                    color: ensureContrast(
                      colors.primary,
                      SURFACE_HEX.light,
                    ),
                  }}
                >
                  {identity?.name ?? t.orgFallbackName}
                </p>
              </div>
              <p className="mt-1 text-xl font-extrabold text-black">{qr.full_name}</p>
              {groupName && <p className="text-sm text-black/70">{groupName}</p>}
              <div
                className="mx-auto mt-3 w-56 [&_svg]:h-auto [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: safeQrSvg(qr.qr_svg) }}
              />
              <p className="mt-3 text-2xl font-black tracking-widest text-black ltr" dir="ltr">
                #{qr.code}
              </p>
              <p className="mt-1 text-xs text-black/60">{t.qrCardScanHint}</p>
            </div>
            <div className="mt-4 flex justify-end">
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> {t.printBtn}
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
