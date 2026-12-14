// Print all QR cards for a group (Phase 19) — one printable sheet
// per student (name, code, QR). Students without a code are listed
// as skipped (the backend answers 422 for them, so their card is
// fetched only when a code exists). Each card is its own
// .qr-card page (page-break-after in print CSS).
import { Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, EmptyState, ErrorBox, Spinner } from './ui'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { safeQrSvg } from '../lib/qrSvg'
import { useQrCards } from '../lib/queries-components'
import { OrgMark } from './OrgIdentityMark'
import {
  orgHeroIdentity,
  orgNameOrNeutral,
  useCurrentOrgIdentity,
} from '../lib/whiteLabel'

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
  const cardsQ = useQrCards(orgId, groupId)
  // Identity-leak fix (Dec 14): bulk cards wear the current org's
  // identity like the single card always did — brand org keeps its
  // exact BE BRAND header, another org prints its own name/logo.
  const { identity } = useCurrentOrgIdentity(orgId)
  const hero = orgHeroIdentity(identity)
  const orgName = hero.isBrandOrg
    ? hero.watermarkWord
    : orgNameOrNeutral(identity, t.orgFallbackName)
  const cards = cardsQ.data?.cards ?? []
  const skipped = cardsQ.data?.skipped ?? 0
  const loading = cardsQ.isPending
  const error = cardsQ.isError
    ? cardsQ.error instanceof Error
      ? apiErrorLabel(t, cardsQ.error.message)
      : t.unknownError
    : null

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{fmt(t.printQrCardsTitle, { group: groupName })}</DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void cardsQ.refetch()} />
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
                  <div className="flex items-center justify-center gap-2">
                    <OrgMark identity={identity} variant="logo" className="h-8 w-8 text-sm" />
                    <p className="max-w-full truncate text-sm font-bold tracking-wide text-black">{orgName}</p>
                  </div>
                  <p className="mt-1 text-xl font-extrabold text-black">{qr.full_name}</p>
                  <p className="text-sm text-black/70">{groupName}</p>
                  <div
                    className="mx-auto mt-3 w-56 [&_svg]:h-auto [&_svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: safeQrSvg(qr.qr_svg) }}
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
