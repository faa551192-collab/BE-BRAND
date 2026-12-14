/**
 * Public password-reset confirm — /reset-password?token=…
 *
 * Backend contract (backend/app/routers/auth.py):
 *   POST /auth/password-reset/confirm { token, new_password }
 *     -> 200 { status: "ok" }; the token is single-use, expires in
 *        60 minutes, and confirming revokes every session.
 *     -> 400 invalid_token for a wrong / used / expired token.
 *     -> 422 validation_error when the password breaks the policy
 *        (at least 10 characters, not a common password).
 *
 * Honest scope: the backend mints reset tokens
 * (POST /auth/password-reset/request) but delivery (WhatsApp OTP /
 * email) is NOT wired yet — roadmap step 7 — so the login page
 * still sends people to their teacher on WhatsApp instead of
 * promising a link. This page is the landing spot the moment
 * delivery lands; until then it only works with a token the
 * platform team hands out, and says so plainly when the link is
 * missing/invalid instead of faking a flow.
 */
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Link2Off } from 'lucide-react'
import { ApiError, api } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { Button, Card, Field, Input } from '../components/ui'

export default function ResetPassword() {
  const { t } = useLang()
  const [params] = useSearchParams()
  const token = params.get('token')?.trim() ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [invalid, setInvalid] = useState(!token)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !token) return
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
      await api('/auth/password-reset/confirm', {
        method: 'POST',
        body: { token, new_password: password },
      })
      setDone(true)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_token') {
        setInvalid(true)
      } else {
        setError(
          err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh bg-background px-4 py-8 text-text sm:py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="bb-hero p-6 text-center">
          <span
            className="bb-glow mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent text-xl font-black text-on-accent"
            aria-hidden="true"
          >
            BE
          </span>
        </div>
        <Card className="mt-6 p-5 sm:p-6">
          {done ? (
            <div className="space-y-3 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-accent" />
              <h1 className="text-xl font-extrabold">{t.resetPasswordDoneTitle}</h1>
              <p className="text-sm leading-6 text-muted">
                {t.resetPasswordDoneBody}
              </p>
              <Link
                to="/login"
                className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 py-2 text-sm font-bold text-on-accent transition hover:bg-accent-strong"
              >
                {t.backToLogin}
              </Link>
            </div>
          ) : invalid ? (
            <div className="space-y-3 text-center">
              <Link2Off className="mx-auto h-10 w-10 text-muted" />
              <h1 className="text-xl font-extrabold">{t.resetPasswordTitle}</h1>
              <p className="text-sm leading-6 text-muted">
                {t.resetPasswordInvalid}
              </p>
              <Link
                to="/login"
                className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 py-2 text-sm font-bold text-on-accent transition hover:bg-accent-strong"
              >
                {t.backToLogin}
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div>
                <h1 className="text-xl font-extrabold">{t.resetPasswordTitle}</h1>
                <p className="mt-1 text-sm leading-6 text-muted">
                  {t.resetPasswordDesc}
                </p>
              </div>
              {error && (
                <p
                  role="alert"
                  className="rounded-2xl border border-danger/30 bg-danger-soft p-3 text-sm text-danger-soft-text"
                >
                  {error}
                </p>
              )}
              <Field label={t.newPassword} required hint={t.passwordTooShort}>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  dir="ltr"
                  className="ltr text-left"
                  required
                />
              </Field>
              <Field label={t.confirmNewPassword} required>
                <Input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  dir="ltr"
                  className="ltr text-left"
                  required
                />
              </Field>
              <Button
                type="submit"
                className="min-h-12 w-full"
                disabled={busy || !password || !confirm}
              >
                {busy ? t.resetPasswordSaving : t.resetPasswordSubmit}
              </Button>
            </form>
          )}
        </Card>
        <p className="mt-6 text-center text-xs text-faint">{t.orgPoweredBy}</p>
      </div>
    </div>
  )
}
