/**
 * TwoFactorCard — TOTP enrollment UI (launch blocker).
 *
 * Backend (app/totp.py) is opt-in for owner/admin/super-admin only;
 * this card renders nothing for ineligible accounts (students,
 * parents, teachers never see a dead control). Flow:
 *   status -> enroll (QR SVG + manual secret + 8 recovery codes,
 *   shown ONCE) -> confirm with a 6-digit code -> enabled.
 * Recovery codes must be acknowledged as saved before confirming,
 * because the backend can never show them again. Disable requires
 * password + a current code (stolen session alone cannot strip it).
 * Login challenge lives in pages/Login.tsx.
 */
import { useState } from 'react'
import { Copy, Download, ShieldCheck, ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { safeQrSvg } from '../lib/qrSvg'
import {
  useTwoFactorConfirm,
  useTwoFactorDisable,
  useTwoFactorEnroll,
  useTwoFactorStatus,
  type TwoFactorEnrollment,
} from '../lib/launch'
import { Badge, Button, Card, Field, Input, Spinner } from './ui'

function groupedSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

export function TwoFactorCard() {
  const { t } = useLang()
  const statusQ = useTwoFactorStatus()
  const enroll = useTwoFactorEnroll()
  const confirm = useTwoFactorConfirm()
  const disable = useTwoFactorDisable()

  const [enrollment, setEnrollment] = useState<TwoFactorEnrollment | null>(
    null,
  )
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [savedCodes, setSavedCodes] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const [disablePassword, setDisablePassword] = useState('')
  const [enrollPassword, setEnrollPassword] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [disableError, setDisableError] = useState<string | null>(null)

  if (statusQ.isPending) {
    return (
      <Card className="p-5">
        <Spinner />
      </Card>
    )
  }
  if (statusQ.isError) {
    return (
      <Card className="p-5">
        <h2 className="font-bold text-text">{t.twoFactorTitle}</h2>
        <p role="alert" className="mt-2 text-sm leading-6 text-danger">
          {t.twoFactorLoadError}
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          onClick={() => void statusQ.refetch()}
        >
          {t.retry}
        </Button>
      </Card>
    )
  }
  // Opt-in admin accounts only — no dead control for anyone else.
  if (!statusQ.data.eligible) return null

  const enabled = statusQ.data.enabled
  const busy = enroll.isPending || confirm.isPending || disable.isPending

  const startEnroll = () => {
    enroll.mutate(enrollPassword, {
      onSuccess: (data) => {
        setEnrollment(data)
        setCode('')
        setCodeError(null)
        setSavedCodes(false)
      },
      onError: (err) =>
        toast.error(
          err instanceof ApiError
            ? apiErrorLabel(t, err.message)
            : t.unknownError,
        ),
    })
  }

  const submitConfirm = () => {
    const clean = code.trim()
    if (!/^\d{6}$/.test(clean)) {
      setCodeError(t.twoFactorCodeInvalid)
      return
    }
    setCodeError(null)
    confirm.mutate(clean, {
      onSuccess: () => {
        setEnrollment(null)
        setCode('')
        toast.success(t.twoFactorEnabledToast)
      },
      onError: () => setCodeError(t.twoFactorInvalidCode),
    })
  }

  const submitDisable = () => {
    if (!disablePassword || !disableCode.trim()) {
      setDisableError(t.fieldRequired)
      return
    }
    setDisableError(null)
    disable.mutate(
      { password: disablePassword, code: disableCode.trim() },
      {
        onSuccess: () => {
          setDisabling(false)
          setDisablePassword('')
          setDisableCode('')
          toast.success(t.twoFactorDisabledToast)
        },
        onError: (err) =>
          setDisableError(
            err instanceof ApiError
              ? apiErrorLabel(t, err.message)
              : t.unknownError,
          ),
      },
    )
  }

  const copySecret = async () => {
    if (!enrollment) return
    try {
      await navigator.clipboard.writeText(enrollment.secret)
      toast.success(t.twoFactorCopied)
    } catch {
      // Clipboard can be unavailable (permissions); the secret is
      // visible on screen either way.
    }
  }

  const downloadCodes = () => {
    if (!enrollment) return
    const blob = new Blob(
      [
        `Be Brand — two-step verification recovery codes\n\n${enrollment.recovery_codes.join('\n')}\n`,
      ],
      { type: 'text/plain' },
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'be-brand-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-text">{t.twoFactorTitle}</h2>
        <Badge tone={enabled ? 'success' : 'warning'}>
          {enabled ? (
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {enabled ? t.twoFactorStatusOn : t.twoFactorStatusOff}
        </Badge>
      </div>
      <p className="mt-1 text-sm leading-6 text-muted">
        {t.twoFactorSubtitle}
      </p>

      {!enabled && !enrollment && (
        <div className="mt-4 space-y-3">
          <Field label={t.currentPassword} required>
            <Input
              type="password"
              autoComplete="current-password"
              value={enrollPassword}
              onChange={(e) => setEnrollPassword(e.target.value)}
            />
          </Field>
          <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={busy || !enrollPassword}
            onClick={startEnroll}
        >
            {enroll.isPending ? t.saving : t.twoFactorEnableBtn}
          </Button>
        </div>
      )}

      {!enabled && enrollment && (
        <div className="mt-4 space-y-5">
          <div>
            <p className="text-sm font-semibold leading-6 text-text">
              {t.twoFactorStep1}
            </p>
            <div
              className="mx-auto mt-3 w-fit rounded-2xl bg-white p-3 [&_svg]:h-48 [&_svg]:w-48"
              // Server-generated QR SVG (segno) encoding the otpauth
              // URI — same pattern as the student QR card.
              dangerouslySetInnerHTML={{ __html: safeQrSvg(enrollment.qr_svg) }}
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted">
                {t.twoFactorSecretLabel}:
              </span>
              <code
                dir="ltr"
                className="rounded-lg bg-surface-muted px-3 py-2 font-mono text-sm font-bold tracking-wider text-text"
              >
                {groupedSecret(enrollment.secret)}
              </code>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void copySecret()}
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                {t.twoFactorCopySecret}
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-warning/40 bg-warning-soft/40 p-4">
            <h3 className="font-bold text-text">
              {t.twoFactorRecoveryTitle}
            </h3>
            <p className="mt-1 text-sm leading-6 text-muted">
              {t.twoFactorRecoveryBody}
            </p>
            <ul
              dir="ltr"
              className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm font-bold text-text"
            >
              {enrollment.recovery_codes.map((c) => (
                <li
                  key={c}
                  className="rounded-lg bg-surface px-3 py-2 text-center"
                >
                  {c}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="secondary"
              className="mt-3"
              onClick={downloadCodes}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {t.twoFactorDownloadCodes}
            </Button>
            <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3 text-sm font-semibold leading-6 text-text">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0 accent-[var(--color-accent)]"
                checked={savedCodes}
                onChange={(e) => setSavedCodes(e.target.checked)}
              />
              {t.twoFactorRecoverySavedLabel}
            </label>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold leading-6 text-text">
              {t.twoFactorStep2}
            </p>
            <Field label={t.twoFactorCodeLabel} required error={codeError}>
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={6}
                placeholder="123456"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                className="ltr text-center text-lg font-bold tracking-[0.3em]"
              />
            </Field>
            <Button
              type="button"
              className="mt-3 w-full sm:w-auto"
              disabled={busy || !savedCodes}
              onClick={submitConfirm}
            >
              {confirm.isPending ? t.saving : t.twoFactorConfirmBtn}
            </Button>
          </div>
        </div>
      )}

      {enabled && !disabling && (
        <Button
          type="button"
          variant="secondary"
          className="mt-4 w-full sm:w-auto"
          onClick={() => setDisabling(true)}
        >
          {t.twoFactorDisableBtn}
        </Button>
      )}

      {enabled && disabling && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-6 text-muted">
            {t.twoFactorDisableBody}
          </p>
          <Field label={t.currentPassword} required>
            <Input
              type="password"
              autoComplete="current-password"
              dir="ltr"
              className="ltr text-left"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
            />
          </Field>
          <Field
            label={t.twoFactorCodeLabel}
            required
            error={disableError}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              maxLength={20}
              placeholder="123456"
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
              className="ltr text-center text-lg font-bold tracking-[0.3em]"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={submitDisable}
            >
              {disable.isPending ? t.saving : t.twoFactorDisableBtn}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setDisabling(false)}
            >
              {t.cancel}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
