// DORMANT (owner decision Dec 13, 2026): card payments disabled —
// payments are Vodafone Cash + InstaPay only, and this component
// is no longer rendered anywhere. Kept, not deleted, in case the
// owner ever re-enables card payment.
//
// Pay-online-by-card entry (Paymob) for one unpaid fee, formerly
// shown next to the Vodafone Cash button on the student/parent homes.
//
// Honest states (owner rule: never fake a payment):
// - idle: tap starts a real backend checkout and opens Paymob's
//   hosted page in a new tab; the fee is marked paid only by the
//   verified webhook, so the toast says the status updates after
//   confirmation.
// - unconfigured: the backend answered 503
//   payment_gateway_not_configured (Paymob keys not set yet). The
//   button disables itself with a plain explanation and every
//   other fee on the page does the same (see lib/onlinePayment).
// - any other failure: localized error toast, button stays usable.

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CreditCard } from 'lucide-react'
import { Button } from './ui'
import { apiErrorLabel, useLang } from '../lib/i18n'
import {
  isGatewayNotConfigured,
  onOnlinePaymentUnconfigured,
  onlinePaymentKnownUnconfigured,
  rememberOnlinePaymentUnconfigured,
  startOnlineCheckout,
} from '../lib/onlinePayment'

export function PayOnlineButton({
  orgId,
  feeId,
}: {
  orgId: string
  feeId: string
}) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [unconfigured, setUnconfigured] = useState(
    onlinePaymentKnownUnconfigured,
  )

  useEffect(
    () => onOnlinePaymentUnconfigured(() => setUnconfigured(true)),
    [],
  )

  const pay = async () => {
    if (busy || unconfigured) return
    setBusy(true)
    try {
      const checkout = await startOnlineCheckout(orgId, feeId)
      window.open(checkout.payment_url, '_blank', 'noopener')
      toast.success(t.payOnlineOpened)
    } catch (err) {
      if (isGatewayNotConfigured(err)) {
        rememberOnlinePaymentUnconfigured()
        setUnconfigured(true)
        toast.error(t.payOnlineNotConfiguredHint)
      } else {
        toast.error(
          err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  if (unconfigured) {
    return (
      <span className="inline-flex flex-col items-start gap-1">
        <Button
          type="button"
          variant="secondary"
          className="min-h-12"
          disabled
          aria-disabled="true"
          title={t.payOnlineNotConfiguredHint}
        >
          <CreditCard className="h-4 w-4" /> {t.payOnlineNotConfigured}
        </Button>
        <span className="max-w-64 text-xs leading-5 text-muted">
          {t.payOnlineNotConfiguredHint}
        </span>
      </span>
    )
  }

  return (
    <Button
      type="button"
      variant="secondary"
      className="min-h-12"
      disabled={busy}
      onClick={() => void pay()}
    >
      <CreditCard className="h-4 w-4" />
      {busy ? t.payOnlineOpening : t.payOnlineTitle}
    </Button>
  )
}
