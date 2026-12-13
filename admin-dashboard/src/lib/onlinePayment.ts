// DORMANT (owner decision Dec 13, 2026): card payments disabled —
// payments are Vodafone Cash + InstaPay only; nothing imports this
// except the dormant OnlinePayment component. Kept, not deleted.
//
// Online card payment (Paymob) — API call + honest unconfigured
// state. Backend contract (backend/app/routers/payments.py):
//   POST /fees/{fee_id}/checkout-online?organization_id=…
//     -> { payment_intent_id, fee_id, amount, currency, gateway,
//          payment_url, gateway_order_id }
//   503 { error: { code: "payment_gateway_not_configured" } } when
//     the Paymob credentials are not set on the server — no fake
//     payment link is ever issued.
//   409 when the fee has nothing left to pay.
// Money is recorded ONLY by the verified Paymob webhook, never by
// the browser returning from the payment page, so the UI must say
// the status updates after confirmation — not claim "paid".
//
// There is no capability-probe endpoint, so "unconfigured" is
// learned from the first 503 and remembered for the browser
// session: every other fee then shows the disabled state up front
// instead of letting the student tap into the same refusal.

import { ApiError, api, qs } from './api'

export interface OnlineCheckout {
  payment_intent_id: string
  fee_id: string
  amount: number
  currency: string
  gateway: string
  payment_url: string
  gateway_order_id: string
}

const UNCONFIGURED_KEY = 'be-brand-online-payment-unconfigured'
const UNCONFIGURED_EVENT = 'be-brand:online-payment-unconfigured'

export function startOnlineCheckout(orgId: string, feeId: string) {
  return api<OnlineCheckout>(
    `/fees/${feeId}/checkout-online${qs({ organization_id: orgId })}`,
    { method: 'POST' },
  )
}

/** True when the backend refused because Paymob is not configured. */
export function isGatewayNotConfigured(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.code === 'payment_gateway_not_configured' || err.status === 503)
  )
}

export function onlinePaymentKnownUnconfigured(): boolean {
  try {
    return sessionStorage.getItem(UNCONFIGURED_KEY) === '1'
  } catch {
    return false
  }
}

/** Remember the 503 for this session and tell every mounted
 *  PayOnlineButton to switch to its disabled state immediately. */
export function rememberOnlinePaymentUnconfigured(): void {
  try {
    sessionStorage.setItem(UNCONFIGURED_KEY, '1')
  } catch {
    // Private mode etc.: the in-page event below still applies.
  }
  window.dispatchEvent(new Event(UNCONFIGURED_EVENT))
}

export function onOnlinePaymentUnconfigured(handler: () => void): () => void {
  window.addEventListener(UNCONFIGURED_EVENT, handler)
  return () => window.removeEventListener(UNCONFIGURED_EVENT, handler)
}

/** Test helper: forget the remembered unconfigured state. */
export function _resetOnlinePaymentStateForTests(): void {
  try {
    sessionStorage.removeItem(UNCONFIGURED_KEY)
  } catch {
    // ignore
  }
}
