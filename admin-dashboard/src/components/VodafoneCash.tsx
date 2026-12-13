// Vodafone Cash UI (Dec 12, 2026): student/parent pay dialog,
// owner number settings, and the claims review list. A pending
// claim is shown honestly as «قيد التأكيد — لسه مش مدفوع»; only
// owner confirmation makes it paid. Supervision sees claim
// status with amounts/references hidden (backend sends null).

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Check, Copy, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, Card, EmptyState, ErrorBox, Field, Input, Spinner } from './ui'
import { API_URL } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { formatEgp } from '../lib/types'
import {
  confirmPaymentClaim,
  getVodafoneCashPayView,
  getVodafoneCashSettings,
  listPaymentClaims,
  rejectPaymentClaim,
  setVodafoneCashNumber,
  submitVodafoneCashClaim,
  type PaymentClaim,
  type VodafoneCashPayView,
} from '../lib/vodafoneCash'

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done)
  } catch {
    toast.error(text)
  }
}

function claimStatusLabel(
  t: ReturnType<typeof useLang>['t'],
  status: PaymentClaim['status'],
): string {
  return status === 'pending_confirmation'
    ? t.vcStatusPending
    : status === 'confirmed'
      ? t.vcStatusConfirmed
      : t.vcStatusRejected
}

/** Pay-with-Vodafone-Cash dialog for one fee (student/parent). */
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
  const [view, setView] = useState<VodafoneCashPayView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reference, setReference] = useState('')
  const [screenshot, setScreenshot] = useState<File | null>(null)
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null)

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
    // Backend cap is 2 MB (vodafone_cash._SCREENSHOT_MAX_BYTES);
    // refuse here with a clear message instead of a server error
    // after the whole claim upload.
    if (file && file.size > 2 * 1024 * 1024) {
      setScreenshot(null)
      setError(t.vcScreenshotTooLarge)
      return
    }
    setError(null)
    setScreenshot(file)
  }
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState<PaymentClaim | null>(null)

  useEffect(() => {
    if (!open || !feeId) return
    setView(null)
    setError(null)
    setSubmitted(null)
    setReference('')
    setScreenshot(null)
    getVodafoneCashPayView(orgId, feeId)
      .then(setView)
      .catch((err) =>
        setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orgId, feeId])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!feeId || !reference.trim()) return
    setBusy(true)
    setError(null)
    try {
      const claim = await submitVodafoneCashClaim(
        orgId,
        feeId,
        reference.trim(),
        screenshot,
      )
      setSubmitted(claim)
      toast.success(t.vcClaimSubmitted)
      onSubmitted?.()
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const pending = submitted ?? view?.pending_claim ?? null

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.vcPayTitle}</DialogTitle>
          <DialogDescription>{t.vcPayDesc}</DialogDescription>
        </DialogHeader>
        {error && <ErrorBox message={error} />}
        {!view && !error && <Spinner />}
        {view && !view.configured && (
          <EmptyState message={t.vcNotConfigured} />
        )}
        {view?.configured && pending && (
          <div className="space-y-2 rounded-2xl border border-border bg-surface p-4">
            <p className="font-bold text-text">{claimStatusLabel(t, pending.status)}</p>
            <p className="text-sm text-muted">
              {t.vcReferenceLabel}: <bdi dir="ltr">{pending.transaction_reference}</bdi>
              {pending.amount_piasters != null && (
                <> · {formatEgp(pending.amount_piasters, lang)}</>
              )}
            </p>
            {pending.status === 'pending_confirmation' && (
              <p className="text-sm text-muted">{t.vcPendingNote}</p>
            )}
          </div>
        )}
        {view?.configured && !pending && (
          <form onSubmit={submit} className="space-y-4">
            <ol className="list-decimal space-y-1 ps-5 text-sm leading-6 text-muted">
              {view.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4">
              <div>
                <p className="text-sm text-muted">{t.vcNumberLabel}</p>
                <p className="text-xl font-extrabold tracking-wide text-text" dir="ltr">
                  {view.vodafone_cash_number}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="min-h-12"
                onClick={() =>
                  view.vodafone_cash_number &&
                  void copyText(view.vodafone_cash_number, t.vcNumberCopied)
                }
              >
                <Copy className="h-4 w-4" /> {t.vcCopyNumber}
              </Button>
              {view.amount_due_piasters != null && (
                <p className="ms-auto text-sm text-muted">
                  {t.vcAmountDue}:{' '}
                  <bdi className="font-extrabold text-text">
                    {formatEgp(view.amount_due_piasters, lang)}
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
                  <bdi dir="ltr">
                    {(screenshot.size / 1024).toFixed(0)} KB
                  </bdi>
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
            <Button type="submit" className="min-h-12 w-full" disabled={busy || !reference.trim()}>
              {busy ? t.vcSending : t.vcSubmitClaim}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Owner-only card: set/clear his Vodafone Cash number. */
export function VodafoneCashSettingsCard({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [number, setNumber] = useState('')
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getVodafoneCashSettings(orgId)
      .then((s) => {
        setConfigured(s.configured)
        setNumber(s.vodafone_cash_number ?? '')
      })
      .catch(() => setConfigured(null))
  }, [orgId])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const s = await setVodafoneCashNumber(orgId, number.trim() || null)
      setConfigured(s.configured)
      setNumber(s.vodafone_cash_number ?? '')
      toast.success(
        s.configured ? t.vcNumberSaved : t.vcNumberRemoved,
      )
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4 sm:p-5">
      <h3 className="font-extrabold text-text">{t.vcName}</h3>
      <p className="mt-1 text-sm leading-6 text-muted">
        {configured ? t.vcSettingsConfigured : t.vcSettingsEmpty}
      </p>
      {error && <ErrorBox message={error} />}
      <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
        <Field label={t.vcYourNumber}>
          <Input
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            placeholder="01012345678"
            dir="ltr"
            inputMode="tel"
          />
        </Field>
        <Button type="submit" className="min-h-12" disabled={busy}>
          {busy ? t.vcSaving : t.vcSaveNumber}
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
