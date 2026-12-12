/**
 * Payment receipt dialog (Phase 20A) — GET /fees/{id}/receipt.
 *
 * Printable (the `.print-sheet` rules in index.css print only the
 * receipt) and shareable on WhatsApp (a wa.me link to the parent
 * with the receipt as prefilled text). A waiver row shows as
 * "إعفاء / Waiver" via its method, never as money collected.
 */
import { useCallback, useEffect, useState } from 'react'
import { MessageCircle, Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, ErrorBox, Spinner } from './ui'
import { api, qs } from '../lib/api'
import { useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { formatEgp, type FeeReceipt } from '../lib/types'
import { buildReceiptText } from '../lib/phase20a'
import { whatsappUrl } from '../lib/whatsapp'
import { identityFromOrg, useOrgIdentity } from '../lib/whiteLabel'
import { OrgBrandHeader, OrgSignature } from './OrgBrandHeader'

export default function ReceiptDialog({
  orgId,
  feeId,
  onClose,
}: {
  orgId: string
  feeId: string
  onClose: () => void
}) {
  const { t, lang } = useLang()
  const [receipt, setReceipt] = useState<FeeReceipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Phase 22B: the receipt wears the org's own identity (logo,
  // name, colors) and the teacher's signature.
  const { data: org } = useOrgIdentity(orgId)
  const identity = identityFromOrg(org)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api<FeeReceipt>(
        `/fees/${feeId}/receipt${qs({ organization_id: orgId })}`,
      )
      setReceipt(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, feeId])

  useEffect(() => {
    void load()
  }, [load])

  const methodLabel = (method: string) =>
    method === 'waiver'
      ? t.methodWaiver
      : method === 'cash'
        ? t.methodCash
        : method === 'transfer'
          ? t.methodTransfer
          : method === 'card'
            ? t.methodCard
            : method === 'wallet'
              ? t.methodWallet
              : method

  const waUrl =
    receipt && receipt.parent_phone
      ? whatsappUrl(
          receipt.parent_phone,
          buildReceiptText(
            {
              orgName: receipt.organization_name,
              studentName: receipt.student_name,
              feeAmountText: formatEgp(receipt.fee.amount, lang),
              paidText: formatEgp(receipt.fee.paid, lang),
              remainingText: formatEgp(receipt.fee.balance, lang),
              description: receipt.fee.description,
              issuedText: formatDate(receipt.issued_at, lang),
            },
            t,
          ),
        )
      : null

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.receiptTitle}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : receipt ? (
          <>
            <div className="print-sheet rounded-xl border border-border p-5">
              <OrgBrandHeader
                identity={identity}
                subtitle={`${t.receiptTitle} · ${formatDate(receipt.issued_at, lang)}`}
              />
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">{t.receiptStudent}</dt>
                  <dd className="font-medium text-text">{receipt.student_name ?? '—'}</dd>
                </div>
                {receipt.fee.description && (
                  <div className="flex justify-between">
                    <dt className="text-muted">{t.descriptionLabel}</dt>
                    <dd className="font-medium text-text">{receipt.fee.description}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted">{t.receiptTotal}</dt>
                  <dd className="font-medium text-text">{formatEgp(receipt.fee.amount, lang)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t.receiptPaid}</dt>
                  <dd className="font-medium text-text">{formatEgp(receipt.fee.paid, lang)}</dd>
                </div>
                {receipt.fee.waived ? (
                  <div className="flex justify-between">
                    <dt className="text-muted">{t.waivedLabel}</dt>
                    <dd className="font-medium text-text">
                      {formatEgp(receipt.fee.waived, lang)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-border pt-2">
                  <dt className="font-semibold text-text">{t.receiptRemaining}</dt>
                  <dd className="font-bold text-text">{formatEgp(receipt.fee.balance, lang)}</dd>
                </div>
              </dl>
              {receipt.payments.length > 0 && (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold text-text">{t.paymentsTitle}</h3>
                  <ul className="space-y-1 text-sm">
                    {receipt.payments.map((p) => (
                      <li key={p.id} className="flex justify-between text-muted">
                        <span>
                          {formatDate(p.received_at, lang)} · {methodLabel(p.method)}
                        </span>
                        <span className={(p.amount ?? 0) < 0 ? 'text-danger' : 'text-text'}>
                          {formatEgp(p.amount, lang)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <OrgSignature identity={identity} label={t.orgGradeCardSignature} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> {t.printBtn}
              </Button>
              {waUrl ? (
                <a href={waUrl} target="_blank" rel="noreferrer">
                  <Button variant="secondary" type="button">
                    <MessageCircle className="h-4 w-4" /> {t.receiptWhatsappBtn}
                  </Button>
                </a>
              ) : (
                <span className="self-center text-sm text-faint">{t.noParentPhone}</span>
              )}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
