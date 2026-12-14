/**
 * ForgotPasswordPanel — phone-first password recovery on the login
 * page, wired to the real WhatsApp OTP backend (app/otp.py):
 *   POST /auth/otp/password-reset/request { phone }
 *   POST /auth/otp/password-reset/confirm { phone, code, new_password }
 *
 * No account enumeration: the request endpoint returns the identical
 * body for existing / unknown / rate-limited numbers, and this panel
 * mirrors that — after requesting, it always shows the same neutral
 * sentence and moves to the code step, whatever the number was.
 * The code arrives from the account's OWN organization WhatsApp
 * number; when that org has not connected WhatsApp no code can
 * arrive, so the teacher/center wa.me fallback stays visible under
 * the form (staff can issue a one-time reset link instead).
 */
import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, api } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { Button, Field, Input } from './ui'

// Matches backend otp_resend_cooldown_seconds default (60s): asking
// sooner is silently rate-limited server-side, so the UI counts down
// instead of letting the user burn requests.
const RESEND_COOLDOWN_SECONDS = 60

/** Arabic-Indic digits typed on Arabic keyboards -> ASCII. */
function asciiDigits(value: string): string {
  // \u0660-\u0669 Arabic-Indic, \u06F0-\u06F9 Extended Arabic-Indic.
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) =>
    String(
      '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9'.indexOf(
        d,
      ) % 10,
    ),
  )
}

export default function ForgotPasswordPanel({
  whatsappHref,
}: {
  whatsappHref?: string | null
}) {
  const { t } = useLang()
  const [step, setStep] = useState<'phone' | 'code' | 'done'>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const id = window.setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => window.clearTimeout(id)
  }, [cooldown])

  const requestCode = async () => {
    if (busy || cooldown > 0) return
    const cleanPhone = asciiDigits(phone).trim()
    if (cleanPhone.replace(/\D/g, '').length < 10) {
      setError(t.loginIdentifierInvalid)
      return
    }
    setBusy(true)
    setError(null)
    try {
      // Uniform response by design — success here only means the
      // request was accepted, never that an account exists.
      await api('/auth/otp/password-reset/request', {
        method: 'POST',
        body: { phone: cleanPhone },
      })
      setPhone(cleanPhone)
      setStep('code')
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    } finally {
      setBusy(false)
    }
  }

  const submitPhone = (e: FormEvent) => {
    e.preventDefault()
    void requestCode()
  }

  const submitCode = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const cleanCode = asciiDigits(code).replace(/\D/g, '')
    if (cleanCode.length !== 6) {
      setError(t.forgotCodeInvalid)
      return
    }
    if (password.length < 10) {
      setError(t.passwordTooShort)
      return
    }
    if (password !== confirm) {
      setError(t.passwordMismatch)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api('/auth/otp/password-reset/confirm', {
        method: 'POST',
        body: { phone, code: cleanCode, new_password: password },
      })
      setStep('done')
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_code') {
        setError(t.forgotCodeInvalid)
      } else {
        setError(
          err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  if (step === 'done') {
    return (
      <p role="status" className="text-sm font-semibold text-text">
        {t.forgotResetDone}
      </p>
    )
  }

  return (
    <div className="space-y-3">
      <p>{t.forgotPasswordHint}</p>
      {step === 'phone' ? (
        <form onSubmit={submitPhone} noValidate className="space-y-3">
          <Field label={t.loginPhone}>
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="01012345678"
              dir="ltr"
              className="ltr text-left"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          <Button type="submit" className="min-h-12 w-full" disabled={busy}>
            {busy ? t.forgotSendingCode : t.forgotSendCode}
          </Button>
        </form>
      ) : (
        <form onSubmit={submitCode} noValidate className="space-y-3">
          <p role="status">{t.forgotCodeSent}</p>
          <Field label={t.forgotCodeLabel}>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              dir="ltr"
              className="ltr text-left tracking-[0.3em]"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label={t.newPassword}>
            <Input
              type="password"
              autoComplete="new-password"
              dir="ltr"
              className="ltr text-left"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label={t.confirmNewPassword}>
            <Input
              type="password"
              autoComplete="new-password"
              dir="ltr"
              className="ltr text-left"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          <Button type="submit" className="min-h-12 w-full" disabled={busy}>
            {busy ? t.forgotResetting : t.forgotResetSubmit}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void requestCode()}
              className="inline-flex min-h-12 items-center px-1 font-bold underline-offset-4 hover:underline disabled:opacity-60"
            >
              {cooldown > 0
                ? fmt(t.forgotResendIn, { n: cooldown })
                : t.forgotResendCode}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('phone')
                setCode('')
                setError(null)
                setCooldown(0)
              }}
              className="inline-flex min-h-12 items-center px-1 font-bold underline-offset-4 hover:underline"
            >
              {t.forgotChangePhone}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
      <div className="border-t border-border pt-2">
        <p>{t.forgotNoCodeHelp}</p>
        {whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex min-h-12 items-center font-bold text-whatsapp underline-offset-4 hover:underline"
          >
            {t.forgotPasswordWhatsapp}
          </a>
        ) : (
          <p className="mt-1">{t.forgotPasswordNoNumber}</p>
        )}
      </div>
    </div>
  )
}
