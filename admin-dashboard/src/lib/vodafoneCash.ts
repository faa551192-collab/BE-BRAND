// Payment rails (owner decisions Dec 12 + Dec 13, 2026): Vodafone
// Cash + InstaPay ONLY — no card/Paymob UI. API types + calls.
// Manual confirmation: a submitted claim is pending_confirmation
// (NOT paid) until the owner (fees) or platform (subscription
// invoices) confirms. Supervision payloads carry amount_piasters /
// transaction_reference as null (payment privacy).
//
// Backend contract (Dec 13):
//   GET/PATCH /organizations/{id}/payment-methods
//   GET  /fees/{feeId}/payment-methods?organization_id=
//   POST /fees/{feeId}/payment-claims?organization_id=
//        form: method, transaction_reference, screenshot?
//   GET  /organizations/{org}/subscription/invoices
//   GET  /organizations/{org}/subscription/invoices/{id}/payment-methods
//   POST /organizations/{org}/subscription/invoices/{id}/payment-claim
//        form: method, transaction_reference, screenshot?

import { api, qs } from './api'

export type PaymentMethodKind = 'vodafone_cash' | 'instapay'

export interface PaymentMethodsSettings {
  vodafone_cash_number: string | null
  instapay_handle: string | null
  instapay_link: string | null
  vodafone_configured: boolean
  instapay_configured: boolean
}

export interface PaymentMethodOption {
  method: PaymentMethodKind
  configured: boolean
  /** Vodafone Cash number or InstaPay handle; null when unset. */
  destination: string | null
  /** InstaPay payment link when the owner saved one. */
  link: string | null
  steps: string[]
}

export interface PaymentClaim {
  id: string
  organization_id: string
  fee_id: string
  student_id: string
  student_name: string | null
  method: PaymentMethodKind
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

export interface FeePaymentMethods {
  fee_id: string
  student_id: string
  status: string
  due_date: string | null
  amount_due_piasters: number | null
  methods: PaymentMethodOption[]
  pending_claim: PaymentClaim | null
}

export function getPaymentMethodsSettings(orgId: string) {
  return api<PaymentMethodsSettings>(`/organizations/${orgId}/payment-methods`)
}

export function setPaymentMethodsSettings(
  orgId: string,
  settings: {
    vodafone_cash_number: string | null
    instapay_handle: string | null
    instapay_link: string | null
  },
) {
  return api<PaymentMethodsSettings>(`/organizations/${orgId}/payment-methods`, {
    method: 'PATCH',
    body: settings,
  })
}

export function getFeePaymentMethods(orgId: string, feeId: string) {
  return api<FeePaymentMethods>(
    `/fees/${feeId}/payment-methods${qs({ organization_id: orgId })}`,
  )
}

export function submitPaymentClaim(
  orgId: string,
  feeId: string,
  method: PaymentMethodKind,
  reference: string,
  screenshot?: File | null,
) {
  const form = new FormData()
  form.append('method', method)
  form.append('transaction_reference', reference)
  if (screenshot) form.append('screenshot', screenshot)
  return api<PaymentClaim>(
    `/fees/${feeId}/payment-claims${qs({ organization_id: orgId })}`,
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

// --- Subscription invoices (teacher pays the platform) -------------

export interface SubscriptionInvoice {
  id: string
  /** 'subscription' | 'whatsapp_addon' (Dec 14). */
  kind?: string
  addon_period_days?: number | null
  billing_cycle?: string
  period_days?: number | null
  extra_students?: number
  extra_amount_piasters?: number
  invoice_number: string | null
  status: string
  amount_piasters: number
  provider: string | null
  receipt_number: string | null
  claim_method: PaymentMethodKind | null
  claim_reference: string | null
  claim_status: string | null
  claim_rejection_reason: string | null
  has_claim_screenshot: boolean
  due_date?: string | null
  created_at?: string | null
  paid_at?: string | null
}

export interface InvoiceClaim {
  method: PaymentMethodKind
  reference: string | null
  status: string
  rejection_reason: string | null
}

export interface InvoicePaymentMethods {
  invoice_id: string
  amount_piasters: number
  status: string
  methods: PaymentMethodOption[]
  claim: InvoiceClaim | null
}

/** The list endpoint may answer a bare array or a page envelope;
 *  normalize both (anything else reads as no invoices, never a
 *  crash on the subscription page). */
export async function listSubscriptionInvoices(
  orgId: string,
): Promise<SubscriptionInvoice[]> {
  const data = await api<unknown>(
    `/organizations/${orgId}/subscription/invoices`,
  )
  if (Array.isArray(data)) return data as SubscriptionInvoice[]
  if (data && typeof data === 'object' && 'items' in data) {
    const items = (data as { items?: unknown }).items
    if (Array.isArray(items)) return items as SubscriptionInvoice[]
  }
  return []
}

export function getInvoicePaymentMethods(orgId: string, invoiceId: string) {
  return api<InvoicePaymentMethods>(
    `/organizations/${orgId}/subscription/invoices/${invoiceId}/payment-methods`,
  )
}

export function submitInvoicePaymentClaim(
  orgId: string,
  invoiceId: string,
  method: PaymentMethodKind,
  reference: string,
  screenshot?: File | null,
) {
  const form = new FormData()
  form.append('method', method)
  form.append('transaction_reference', reference)
  if (screenshot) form.append('screenshot', screenshot)
  return api<InvoiceClaim>(
    `/organizations/${orgId}/subscription/invoices/${invoiceId}/payment-claim`,
    { method: 'POST', formData: form },
  )
}

// --- Legacy Vodafone-Cash-only exports (kept working) --------------
// These now ride the payment-methods endpoints above so existing
// imports keep working against the Dec 13 backend.

export interface VodafoneCashSettings {
  configured: boolean
  /** Owner only; null for supervision / when not configured. */
  vodafone_cash_number: string | null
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

export async function getVodafoneCashSettings(
  orgId: string,
): Promise<VodafoneCashSettings> {
  const s = await getPaymentMethodsSettings(orgId)
  return {
    configured: s.vodafone_configured,
    vodafone_cash_number: s.vodafone_cash_number,
  }
}

export async function setVodafoneCashNumber(
  orgId: string,
  number: string | null,
): Promise<VodafoneCashSettings> {
  // PATCH takes all three fields — read first so saving the number
  // never clears the owner's InstaPay handle/link.
  const current = await getPaymentMethodsSettings(orgId)
  const s = await setPaymentMethodsSettings(orgId, {
    vodafone_cash_number: number,
    instapay_handle: current.instapay_handle,
    instapay_link: current.instapay_link,
  })
  return {
    configured: s.vodafone_configured,
    vodafone_cash_number: s.vodafone_cash_number,
  }
}

export async function getVodafoneCashPayView(
  orgId: string,
  feeId: string,
): Promise<VodafoneCashPayView> {
  const view = await getFeePaymentMethods(orgId, feeId)
  const vodafone = view.methods.find((m) => m.method === 'vodafone_cash')
  return {
    fee_id: view.fee_id,
    student_id: view.student_id,
    status: view.status,
    due_date: view.due_date,
    configured: vodafone?.configured ?? false,
    vodafone_cash_number: vodafone?.destination ?? null,
    amount_due_piasters: view.amount_due_piasters,
    steps: vodafone?.steps ?? [],
    pending_claim: view.pending_claim,
  }
}

export function submitVodafoneCashClaim(
  orgId: string,
  feeId: string,
  reference: string,
  screenshot?: File | null,
) {
  return submitPaymentClaim(orgId, feeId, 'vodafone_cash', reference, screenshot)
}

// Claim status labels live in lib/i18n.tsx (vcStatus*) so they
// localize with the rest of the UI.
