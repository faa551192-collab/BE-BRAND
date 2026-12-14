// WhatsApp automation add-on (owner decision Dec 14): manual wa.me
// sending is included FREE for every organization; AUTOMATIC
// sending from the org's own connected number is an optional PAID
// add-on per org. Buying creates/reuses the add-on invoice (paid
// by Vodafone Cash / InstaPay claim in the subscription invoices
// list); activation happens ONLY after a platform admin confirms
// the payment — this card never renders a submitted claim as
// active, and never invents a price when none is configured.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { MessageCircle } from 'lucide-react'
import { Badge, Button, Card, ErrorBox, Skeleton } from './ui'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { formatDate, formatMoney } from '../lib/format'
import {
  getWhatsAppAddon,
  purchaseWhatsAppAddon,
  type WhatsAppAutomationAddon,
} from '../lib/whatsappSettings'

export function WhatsAppAddonCard({
  orgId,
  showPayLink = false,
  onInvoiceReady,
}: {
  orgId: string
  /** On the WhatsApp settings screen the invoice itself lives on
   *  the subscription page; link there instead of duplicating the
   *  claim form. */
  showPayLink?: boolean
  onInvoiceReady?: () => void
}) {
  const { t, lang } = useLang()
  const [addon, setAddon] = useState<WhatsAppAutomationAddon | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buying, setBuying] = useState(false)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      setAddon((await getWhatsAppAddon(orgId)).automation)
    } catch (err) {
      setLoadError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  const buy = async () => {
    if (buying) return
    setBuying(true)
    setError(null)
    try {
      const result = await purchaseWhatsAppAddon(orgId)
      setAddon(result.automation)
      toast.success(t.waAddonInvoiceReady)
      onInvoiceReady?.()
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    } finally {
      setBuying(false)
    }
  }

  if (loadError) {
    return (
      <Card className="mb-6 p-5">
        <h2 className="mb-3 font-bold text-text">{t.waAddonTitle}</h2>
        <ErrorBox message={loadError} onRetry={() => void load()} />
      </Card>
    )
  }
  if (!addon) {
    return (
      <Card className="mb-6 p-5" aria-busy="true">
        <h2 className="mb-3 font-bold text-text">{t.waAddonTitle}</h2>
        <Skeleton className="h-24 w-full" />
      </Card>
    )
  }

  const pending = addon.status === 'pending_confirmation'
  const statusText = addon.active
    ? addon.current_period_end
      ? `${t.waAddonActiveUntil} ${formatDate(addon.current_period_end, lang)}`
      : t.waAddonActive
    : pending
      ? t.waAddonPending
      : addon.status === 'expired'
        ? t.waAddonExpired
        : t.waAddonInactive

  return (
    <Card className="mb-6 p-5">
      <div className="rounded-2xl bg-surface-muted p-3">
        <p className="font-bold text-text">{t.waManualFreeTitle}</p>
        <p className="mt-1 text-sm leading-6 text-muted">
          {t.waManualFreeBody}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-whatsapp text-on-whatsapp">
          <MessageCircle className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-bold text-text">{t.waAddonTitle}</h2>
        <Badge
          tone={addon.active ? 'success' : pending ? 'warning' : 'neutral'}
        >
          {addon.active
            ? t.waAddonActive
            : pending
              ? t.vcStatusPending
              : t.waAddonInactive}
        </Badge>
      </div>

      <p className="mt-3 text-sm leading-6 text-muted">{t.waAddonBody}</p>
      {addon.included_messages !== null &&
        addon.included_messages !== undefined && (
          <p className="mt-2 text-sm leading-6 text-muted">
            {t.waAddonIncludedBalance}:{' '}
            <bdi dir="ltr" className="font-bold text-text">
              {addon.used_messages ?? 0} / {addon.included_messages}
            </bdi>
            {!addon.active && <> — {t.waAddonIncludedLocked}</>}
          </p>
        )}
      <p className="mt-2 text-sm font-semibold text-text">{statusText}</p>
      {addon.claim_status === 'rejected' &&
        addon.claim_rejection_reason && (
          <p className="mt-1 break-words text-sm text-muted">
            {t.vcRejectionReason}: {addon.claim_rejection_reason}
          </p>
        )}

      {addon.price_configured && addon.price_piasters !== null ? (
        <p className="mt-2 text-sm text-muted">
          {t.waAddonPrice}:{' '}
          <bdi className="font-extrabold text-text">
            {formatMoney(addon.price_piasters, lang)}
          </bdi>{' '}
          / <bdi>{addon.period_days}</bdi> {t.waAddonDays}
        </p>
      ) : (
        <p className="mt-2 text-sm leading-6 text-muted">
          {t.waAddonPriceUnconfigured}
        </p>
      )}

      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          className="min-h-12"
          disabled={!addon.price_configured || pending || buying}
          onClick={() => void buy()}
        >
          {buying
            ? t.waAddonBuying
            : addon.active || addon.status === 'expired'
              ? t.waAddonRenew
              : t.waAddonBuy}
        </Button>
        {showPayLink && addon.open_invoice_id && (
          <Link
            to="/subscription"
            className="inline-flex min-h-12 items-center font-bold text-accent underline-offset-4 hover:underline"
          >
            {t.subInvoicesTitle}
          </Link>
        )}
      </div>
      <p className="mt-2 text-sm leading-6 text-muted">
        {t.waAddonPayHint}
      </p>
    </Card>
  )
}
