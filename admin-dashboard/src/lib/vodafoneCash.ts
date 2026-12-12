// Vodafone Cash rail (owner decision Dec 12, 2026) — API types +
// calls. Manual confirmation: a submitted claim is
// pending_confirmation (NOT paid) until the owner confirms.
// Supervision payloads carry amount_piasters /
// transaction_reference as null (payment privacy).

import { api, qs } from './api'

export interface VodafoneCashSettings {
  configured: boolean
  /** Owner only; null for supervision / when not configured. */
  vodafone_cash_number: string | null
}

export interface PaymentClaim {
  id: string
  organization_id: string
  fee_id: string
  student_id: string
  student_name: string | null
  amount_piasters: number | null
  transaction_reference: string | null
  has_screenshot: boolean
  status: 'pending_confirmation' | 'confirmed' | 'rejected'
  rejection_reason: string | null
  payment_id: string | null
  created_at: string
  reviewed_at: string | null
  fee_status?: string | null
  fee_balance_piasters?: number | null
}

export interface VodafoneCashPayView {
  fee_id: string
  student_id: string
  status: string
  due_date: string | null
  configured: boolean
  vodafone_cash_number: string | null
  amount_due_piasters: number | null
  steps: string[]
  pending_claim: PaymentClaim | null
}

export function getVodafoneCashSettings(orgId: string) {
  return api<VodafoneCashSettings>(`/organizations/${orgId}/vodafone-cash`)
}

export function setVodafoneCashNumber(orgId: string, number: string | null) {
  return api<VodafoneCashSettings>(`/organizations/${orgId}/vodafone-cash`, {
    method: 'PATCH',
    body: { vodafone_cash_number: number },
  })
}

export function getVodafoneCashPayView(orgId: string, feeId: string) {
  return api<VodafoneCashPayView>(
    `/fees/${feeId}/vodafone-cash${qs({ organization_id: orgId })}`,
  )
}

export function submitVodafoneCashClaim(
  orgId: string,
  feeId: string,
  reference: string,
  screenshot?: File | null,
) {
  const form = new FormData()
  form.append('transaction_reference', reference)
  if (screenshot) form.append('screenshot', screenshot)
  return api<PaymentClaim>(
    `/fees/${feeId}/vodafone-cash-claims${qs({ organization_id: orgId })}`,
    { method: 'POST', formData: form },
  )
}

export function listPaymentClaims(orgId: string, status?: string) {
  return api<PaymentClaim[]>(
    `/finance/payment-claims${qs({ organization_id: orgId, status })}`,
  )
}

export function confirmPaymentClaim(orgId: string, claimId: string) {
  return api<PaymentClaim>(
    `/finance/payment-claims/${claimId}/confirm${qs({ organization_id: orgId })}`,
    { method: 'POST' },
  )
}

export function rejectPaymentClaim(
  orgId: string,
  claimId: string,
  reason: string,
) {
  return api<PaymentClaim>(
    `/finance/payment-claims/${claimId}/reject${qs({ organization_id: orgId })}`,
    { method: 'POST', body: { reason } },
  )
}

// Claim status labels live in lib/i18n.tsx (vcStatus*) so they
// localize with the rest of the UI.
