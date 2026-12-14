// Payment-methods UI (Dec 12 + Dec 13, 2026): student/parent pay
// dialog with Vodafone Cash | InstaPay choice, owner settings for
// both destinations, and the claims review list. A pending claim
// is shown honestly as «قيد التأكيد — لسه مش مدفوع»; only owner
// confirmation makes it paid. Supervision sees claim status with
// amounts/references hidden (backend sends null). No card/Paymob
// UI (owner decision Dec 13).

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Check, Copy, ExternalLink, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, Card, EmptyState, ErrorBox, Field, Input, Spinner } from './ui'
import { API_URL } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { cn } from '../lib/utils'
import { formatEgp } from '../lib/types'
import {
  confirmPaymentClaim,
  getFeePaymentMethods,
  getPaymentMethodsSettings,
  listPaymentClaims,
  rejectPaymentClaim,
  setPaymentMethodsSettings,
  submitPaymentClaim,
  type FeePaymentMethods,
  type PaymentClaim,
  type PaymentMethodKind,
  type PaymentMethodOption,
} from '../lib/vodafoneCash'

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done)
  } catch {
    toast.error(text)
  }
}

export function paymentMethodKindLabel(
  t: ReturnType<typeof useLang>['t'],
  method: PaymentMethodKind | string | null | undefined,
): string {
  return method === 'instapay' ? t.instapayName : t.vcName
}

function claimStatusLabel(
  t: ReturnType<typeof useLang>['t'],
  status: PaymentClaim['status'] | string,
): string {
  return status === 'pending_confirmation' || status === 'pending'
    ? t.vcStatusPending
    : status === 'confirmed'
      ? t.vcStatusConfirmed
      : t.vcStatusRejected
}

/**
 * Shared method-choice claim form (fee dialog + subscription
 * invoice dialog): Vodafone Cash | InstaPay radio choice (≥48px
 * targets), only configured methods selectable, copyable
 * destination (+ open-link button for an InstaPay link), backend
 * steps, then reference + optional screenshot submit. Neither
 * configured → honest empty state, no fake form.
 */
export function PaymentMethodClaimForm({
  methods,
  amountPiasters,
  busy,
  onSubmit,
}: {
  methods: PaymentMethodOption[]
  amountPiasters: number | null
  busy: boolean
  onSubmit: (
    method: PaymentMethodKind,
    reference: string,
    screenshot: File | null,
  ) => void
}) {
  const { t, lang } = useLang()
  const groupName = useId()
  const configured = methods.filter((m) => m.configured)
  const [selected, setSelected] = useState<PaymentMethodKind | null>(
    configured[0]?.method ?? null,
  )
  const [reference, setReference] = useState('')
  const [screenshot, setScreenshot] = useState<File | null>(null)
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Keep the selection on a configured method if the options load
  // or change under us.
  useEffect(() => {
    if (!selected || !configured.some((m) => m.method === selected)) {
      setSelected(configured[0]?.method ?? null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methods])

  // Thumbnail preview for the chosen screenshot (upload UX
  // standard: see what you picked, remove it in place).
  useEffect(() => {
    if (!screenshot) {
      setScreenshotPreview(null)
      return
    }
    const url = URL.createObjectURL(screenshot)
    setScreenshotPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [screenshot])

  const pickScreenshot = (file: File | null) => {
    // Backend cap is 2 MB; refuse here with a clear message
    // instead of a server error after the whole claim upload.
    if (file && file.size > 2 * 1024 * 1024) {
      setScreenshot(null)
      setError(t.vcScreenshotTooLarge)
      return
    }
    setError(null)
    setScreenshot(file)
  }

  if (configured.length === 0) {
    return <EmptyState message={t.pmNotConfigured} />
  }

  const current =
    configured.find((m) => m.method === selected) ?? configured[0]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!reference.trim()) return
    onSubmit(current.method, reference.trim(), screenshot)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <ErrorBox message={error} />}
      <fieldset>
        <legend className="mb-2 text-sm font-bold text-text">
          {t.pmChooseMethod}
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {methods.map((option) => {
            const label = paymentMethodKindLabel(t, option.method)
            const checked = option.configured && current.method === option.method
            return (
              <label
                key={option.method}
                className={cn(
                  'flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border p-3',
                  checked
                    ? 'border-accent bg-accent-soft'
                    : 'border-border bg-surface',
                  !option.configured && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name={groupName}
                  value={option.method}
                  checked={checked}
                  disabled={!option.configured}
                  onChange={() => setSelected(option.method)}
                  className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <span className="block font-bold text-text">{label}</span>
                  {!option.configured && (
                    <span className="block text-xs text-muted">
                      {fmt(t.pmMethodNotConfigured, { method: label })}
                    </span>
                  )}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      {current.steps.length > 0 && (
        <ol className="list-decimal space-y-1 ps-5 text-sm leading-6 text-muted">
          {current.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            {current.method === 'instapay'
              ? t.instapayHandleLabel
              : t.vcNumberLabel}
          </p>
          <p
            className="break-all text-xl font-extrabold tracking-wide text-text"
            dir="ltr"
          >
            {current.destination}
          </p>
        </div>
        {current.destination && (
          <Button
            type="button"
            variant="secondary"
            className="min-h-12"
            onClick={() =>
              current.destination &&
              void copyText(current.destination, t.pmCopied)
            }
          >
            <Copy className="h-4 w-4" /> {t.pmCopy}
          </Button>
        )}
        {current.method === 'instapay' && current.link && (
          <a
            href={current.link}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 py-2 text-sm font-bold text-on-accent transition hover:bg-accent-strong"
          >
            <ExternalLink className="h-4 w-4" /> {t.pmOpenInstapay}
          </a>
        )}
        {amountPiasters != null && (
          <p className="ms-auto text-sm text-muted">
            {t.vcAmountDue}:{' '}
            <bdi className="font-extrabold text-text">
              {formatEgp(amountPiasters, lang)}
            </bdi>
          </p>
        )}
      </div>

      <Field label={t.vcReferenceField} required>
        <Input
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder={t.vcReferenceExample}
          dir="ltr"
          required
        />
      </Field>
      <Field label={t.vcScreenshotOptional}>
        <Input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => pickScreenshot(e.target.files?.[0] ?? null)}
        />
      </Field>
      {screenshot && screenshotPreview && (
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3">
          <img
            src={screenshotPreview}
            alt=""
            className="h-14 w-14 rounded-xl object-cover"
          />
          <p className="min-w-0 flex-1 truncate text-sm text-muted">
            <bdi dir="ltr">{screenshot.name}</bdi>
            {' · '}
            <bdi dir="ltr">{(screenshot.size / 1024).toFixed(0)} KB</bdi>
          </p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-12"
            onClick={() => setScreenshot(null)}
          >
            <X className="h-4 w-4" /> {t.vcScreenshotRemove}
          </Button>
        </div>
      )}
      <Button
        type="submit"
        className="min-h-12 w-full"
        disabled={busy || !reference.trim()}
      >
        {busy ? t.vcSending : t.vcSubmitClaim}
      </Button>
    </form>
  )
}

/** Pay dialog for one fee (student/parent): Vodafone Cash or
 *  InstaPay, whichever the teacher configured. */
export function VodafoneCashPayDialog({
  orgId,
  feeId,
  open,
  onClose,
  onSubmitted,
}: {
  orgId: string
  feeId: string | null
  open: boolean
  onClose: () => void
  onSubmitted?: () => void
}) {
  const { t, lang } = useLang()
  const [view, setView] = useState<FeePaymentMethods | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState<PaymentClaim | null>(null)

  useEffect(() => {
    if (!open || !feeId) return
    setView(null)
    setError(null)
    setSubmitted(null)
    getFeePaymentMethods(orgId, feeId)
      .then(setView)
      .catch((err) =>
        setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orgId, feeId])

  const submit = async (
    method: PaymentMethodKind,
    reference: string,
    screenshot: File | null,
  ) => {
    if (!feeId) return
    setBusy(true)
    setError(null)
    try {
      const claim = await submitPaymentClaim(
        orgId,
        feeId,
        method,
        reference,
        screenshot,
      )
      setSubmitted(claim)
      toast.success(t.pmClaimSubmitted)
      onSubmitted?.()
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const claim = submitted ?? view?.pending_claim ?? null
  // A rejected claim is shown with its reason AND the form again so
  // the student can retry; pending/confirmed replaces the form.
  const claimBlocksForm = claim !== null && claim.status !== 'rejected'

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.pmPayTitle}</DialogTitle>
          <DialogDescription>{t.pmPayDesc}</DialogDescription>
        </DialogHeader>
        {error && <ErrorBox message={error} />}
        {!view && !error && <Spinner />}
        {view && claim && (
          <div className="mb-4 space-y-2 rounded-2xl border border-border bg-surface p-4">
            <p className="font-bold text-text">{claimStatusLabel(t, claim.status)}</p>
            <p className="text-sm text-muted">
              {t.pmMethodLabel}: {paymentMethodKindLabel(t, claim.method)}
              {claim.transaction_reference && (
                <>
                  {' · '}
                  {t.vcReferenceLabel}:{' '}
                  <bdi dir="ltr">{claim.transaction_reference}</bdi>
                </>
              )}
              {claim.amount_piasters != null && (
                <> · {formatEgp(claim.amount_piasters, lang)}</>
              )}
            </p>
            {claim.status === 'pending_confirmation' && (
              <p className="text-sm text-muted">{t.vcPendingNote}</p>
            )}
            {claim.status === 'rejected' && claim.rejection_reason && (
              <p className="text-sm text-muted">
                {t.vcRejectionReason}: {claim.rejection_reason}
              </p>
            )}
          </div>
        )}
        {view && !claimBlocksForm && (
          <PaymentMethodClaimForm
            methods={view.methods}
            amountPiasters={view.amount_due_piasters}
            busy={busy}
            onSubmit={(method, reference, screenshot) =>
              void submit(method, reference, screenshot)
            }
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Owner-only card: Vodafone Cash number + InstaPay handle/link,
 *  saved together in one PATCH. */
export function VodafoneCashSettingsCard({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [number, setNumber] = useState('')
  const [handle, setHandle] = useState('')
  const [link, setLink] = useState('')
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getPaymentMethodsSettings(orgId)
      .then((s) => {
        setConfigured(s.vodafone_configured || s.instapay_configured)
        setNumber(s.vodafone_cash_number ?? '')
        setHandle(s.instapay_handle ?? '')
        setLink(s.instapay_link ?? '')
      })
      .catch((err) =>
        setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const s = await setPaymentMethodsSettings(orgId, {
        vodafone_cash_number: number.trim() || null,
        instapay_handle: handle.trim() || null,
        instapay_link: link.trim() || null,
      })
      setConfigured(s.vodafone_configured || s.instapay_configured)
      setNumber(s.vodafone_cash_number ?? '')
      setHandle(s.instapay_handle ?? '')
      setLink(s.instapay_link ?? '')
      toast.success(t.pmSaved)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4 sm:p-5">
      <h3 className="font-extrabold text-text">{t.pmSettingsTitle}</h3>
      <p className="mt-1 text-sm leading-6 text-muted">
        {configured ? t.vcSettingsConfigured : t.vcSettingsEmpty}
      </p>
      {error && <ErrorBox message={error} />}
      <form onSubmit={save} className="mt-3 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t.vcYourNumber}>
            <Input
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="01012345678"
              dir="ltr"
              inputMode="tel"
            />
          </Field>
          <Field label={t.instapayHandleField} hint={t.instapayHandleHint}>
            <Input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="name@instapay"
              dir="ltr"
            />
          </Field>
        </div>
        <Field label={t.instapayLinkField} hint={t.instapayLinkHint}>
          <Input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://ipn.eg/…"
            dir="ltr"
            inputMode="url"
          />
        </Field>
        <Button type="submit" className="min-h-12" disabled={busy}>
          {busy ? t.vcSaving : t.pmSave}
        </Button>
      </form>
    </Card>
  )
}

/** Claims list: owner confirms/rejects; supervision status-only. */
export function VodafoneCashClaimsPanel({
  orgId,
  isOwner,
}: {
  orgId: string
  isOwner: boolean
}) {
  const { t, lang } = useLang()
  const [claims, setClaims] = useState<PaymentClaim[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      setClaims(await listPaymentClaims(orgId))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (claim: PaymentClaim, kind: 'confirm' | 'reject') => {
    setBusyId(claim.id)
    try {
      if (kind === 'confirm') {
        await confirmPaymentClaim(orgId, claim.id)
        toast.success(t.vcConfirmedToast)
      } else {
        const reason = (rejectReasons[claim.id] ?? '').trim()
        if (!reason) {
          toast.error(t.vcRejectReasonRequired)
          return
        }
        await rejectPaymentClaim(orgId, claim.id, reason)
        toast.success(t.vcRejectedToast)
      }
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusyId(null)
    }
  }

  const openScreenshot = async (claim: PaymentClaim) => {
    try {
      const res = await fetch(
        `${API_URL}/finance/payment-claims/${claim.id}/screenshot?organization_id=${orgId}`,
        { credentials: 'include' },
      )
      if (!res.ok) throw new Error(String(res.status))
      const url = URL.createObjectURL(await res.blob())
      window.open(url, '_blank', 'noopener')
    } catch {
      toast.error(t.vcScreenshotOpenFailed)
    }
  }

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />
  if (!claims) return <Spinner />
  if (claims.length === 0)
    return <EmptyState message={t.vcNoClaims} />

  return (
    <div className="space-y-3">
      {claims.map((claim) => (
        <Card key={claim.id} className="p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p className="font-bold text-text">{claim.student_name ?? '—'}</p>
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent-soft-text">
              {paymentMethodKindLabel(t, claim.method)}
            </span>
            <p className="text-sm font-semibold text-muted">
              {claimStatusLabel(t, claim.status)}
            </p>
            {claim.amount_piasters != null && (
              <bdi className="font-extrabold text-text">
                {formatEgp(claim.amount_piasters, lang)}
              </bdi>
            )}
            {claim.transaction_reference && (
              <span className="text-sm text-muted">
                {t.vcReferenceShort}: <bdi dir="ltr">{claim.transaction_reference}</bdi>
              </span>
            )}
            {claim.has_screenshot && isOwner && (
              <Button
                type="button"
                variant="secondary"
                className="min-h-12"
                onClick={() => void openScreenshot(claim)}
              >
                {t.vcScreenshot}
              </Button>
            )}
          </div>
          {claim.status === 'rejected' && claim.rejection_reason && (
            <p className="mt-1 text-sm text-muted">{t.vcRejectionReason}: {claim.rejection_reason}</p>
          )}
          {isOwner && claim.status === 'pending_confirmation' && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Button
                type="button"
                className="min-h-12"
                disabled={busyId === claim.id}
                onClick={() => void act(claim, 'confirm')}
              >
                <Check className="h-4 w-4" /> {t.vcConfirmReceipt}
              </Button>
              <Field label={t.vcRejectionReason}>
                <Input
                  value={rejectReasons[claim.id] ?? ''}
                  onChange={(e) =>
                    setRejectReasons((r) => ({ ...r, [claim.id]: e.target.value }))
                  }
                  placeholder={t.vcRejectReasonExample}
                />
              </Field>
              <Button
                type="button"
                variant="secondary"
                className="min-h-12"
                disabled={busyId === claim.id}
                onClick={() => void act(claim, 'reject')}
              >
                <X className="h-4 w-4" /> {t.vcReject}
              </Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  )
}
