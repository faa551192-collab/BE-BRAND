import { useMemo, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Lightbulb, LogIn } from 'lucide-react'
import { landingPathFor, useAuth } from '../lib/auth'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { ApiError } from '../lib/api'
import { loadLastRoute } from '../lib/phase23a' // Phase 23A
import { whatsappUrl } from '../lib/whatsapp'
import { Button, Card, Field, Input, Spinner } from '../components/ui'
import {
  ensureContrast,
  logoSrc,
  orgColors,
  readableTextOn,
  resolveLoginTheme,
} from '../lib/whiteLabel'
import { useTheme } from '../lib/theme'
import { ACCENT_HEX, SURFACE_HEX } from '../lib/tokenColors'
import { useLoginIdentity } from '../lib/queries-student'

/**
 * Login (Phase 22B, white label) — the page reads the org from the
 * link BEFORE rendering (?org=<slug>), so each teacher's students
 * see their own identity:
 * - 'cinematic' — Be Brand's own login (teacher photo + BE BRAND
 *   wordmark). ONLY for the brand org; no other org ever renders
 *   it (the backend rejects 'cinematic' for them).
 * - 'branded' — the org's own logo, name, welcome line and colors.
 * - 'lamp' — the pull-lamp login (an ADDITIONAL theme, not a
 *   replacement: the cinematic login stays; the final call on
 *   replacing it is still OPEN for the owner). Warm stage, a hanging
 *   lamp; pull the cord and the light comes on with the form.
 * - 'neutral' — no org in the link (or an unknown slug): a plain
 *   platform login, no teacher's identity.
 * Warm-light theme (Dec 13): every theme renders on cream/peach/
 * purple surfaces; white-label logic is unchanged.
 */
export default function Login() {
  const { t, toggle: toggleLang } = useLang()
  const { resolved: resolvedTheme } = useTheme()
  const { login, completeTotpLogin } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // The org comes from /o/:slug/login or from ?org=<slug> — the
  // landing page links the first form, shared links the second.
  const { slug: paramSlug } = useParams<{ slug: string }>()
  const orgSlug = paramSlug ?? params.get('org')
  // Identity resolves before a theme renders — never flash the
  // wrong teacher's identity (undefined = still resolving).
  const identityQ = useLoginIdentity(orgSlug)
  const identity = orgSlug
    ? identityQ.isPending
      ? undefined
      : (identityQ.data ?? null)
    : null
  const [lampOn, setLampOn] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [forgotOpen, setForgotOpen] = useState(false)
  // 2FA login challenge: set when the account has TOTP on; the
  // password step issued NO session yet.
  const [totpChallenge, setTotpChallenge] = useState<string | null>(null)
  const [totpCode, setTotpCode] = useState('')

  const schema = useMemo(
    () =>
      z.object({
        email: z.string().trim().min(1, t.fieldRequired).refine(
          (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || /^[+0-9٠-٩\s-]{10,}$/.test(v),
          t.loginIdentifierInvalid,
        ),
        password: z.string().min(1, t.fieldRequired),
      }),
    [t],
  )
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ email: string; password: string }>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  // login() stays in the auth context: it owns the session/refresh
  // dance, so wrapping it in a mutation would only duplicate state.
  const submit = handleSubmit(async (values) => {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const { me, totpChallenge: challenge } = await login(
        values.email.trim(),
        values.password,
      )
      if (challenge) {
        setTotpChallenge(challenge)
        return
      }
      // Step 5: restore ONLY this user's last route, and only if
      // their role may open it. The old device-wide restore sent a
      // parent to the owner's /subscription permission error.
      navigate(landingPathFor(me, me ? loadLastRoute(me.id) : null), {
        replace: true,
      })
    } catch (err) {
      if (err instanceof ApiError) {
        // Step 5: backend messages are English — translate the known
        // ones («Invalid email or password.» leaked raw).
        setError(apiErrorLabel(t, err.message))
      } else {
        setError(t.unexpectedError)
      }
    } finally {
      setBusy(false)
    }
  })

  const submitTotp = async () => {
    if (busy || !totpChallenge) return
    const code = totpCode.trim()
    if (!code) {
      setError(t.twoFactorCodeInvalid)
      return
    }
    setError(null)
    setBusy(true)
    try {
      const me = await completeTotpLogin(totpChallenge, code)
      navigate(landingPathFor(me, me ? loadLastRoute(me.id) : null), {
        replace: true,
      })
    } catch (err) {
      if (err instanceof ApiError && err.message.includes('challenge')) {
        setTotpChallenge(null)
        setTotpCode('')
        setError(t.twoFactorChallengeExpired)
      } else if (err instanceof ApiError && err.status === 429) {
        setError(apiErrorLabel(t, err.message))
      } else {
        setError(t.twoFactorInvalidCode)
      }
    } finally {
      setBusy(false)
    }
  }

  // Step 5: password field with show/hide toggle (every theme's
  // warm-light card shares it; `dark` kept for call-site parity).
  const passwordField = (dark: boolean) => (
    <Field label={t.password} error={errors.password?.message}>
      <div className="relative">
        <Input
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          required
          dir="ltr"
          className={dark ? 'ltr pe-12 text-left' : 'ltr pe-12 text-left'}
          {...register('password')}
        />
        <button
          type="button"
          onClick={() => setShowPassword((v) => !v)}
          aria-label={showPassword ? t.hidePassword : t.showPassword}
          aria-pressed={showPassword}
          title={showPassword ? t.hidePassword : t.showPassword}
          className={`absolute end-0 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full ${
            dark ? 'text-muted hover:text-text' : 'text-muted hover:text-text'
          }`}
        >
          {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
    </Field>
  )

  // Step 5: forgot-password + language row. HONEST interim flow:
  // WhatsApp-OTP reset is roadmap step 7 (needs WhatsApp Business
  // API), so we do NOT fake a reset — the user messages the teacher/
  // org on WhatsApp (org phone from the login identity when the
  // link carries an org) and gets a new password from them.
  const forgotRow = (dark: boolean) => {
    const orgPhone = identity?.organization?.phone
    const wa = whatsappUrl(orgPhone, t.forgotPassword)
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setForgotOpen((v) => !v)}
            aria-expanded={forgotOpen}
            className={`inline-flex min-h-12 items-center px-1 text-sm font-semibold underline-offset-4 hover:underline ${
              dark ? 'text-text' : 'text-text'
            }`}
          >
            {t.forgotPassword}
          </button>
          <button
            type="button"
            onClick={toggleLang}
            className={`inline-flex min-h-12 items-center px-1 text-sm font-semibold underline-offset-4 hover:underline ${
              dark ? 'text-text' : 'text-text'
            }`}
          >
            {t.language}
          </button>
        </div>
        {/* Teacher free month is by application + owner approval
            (Dec 13) — never a self-service teacher account. */}
        <Link
          to="/apply"
          className="inline-flex min-h-12 items-center px-1 text-sm font-black text-accent underline-offset-4 hover:underline"
        >
          {t.trialApplyLink}
        </Link>
        {forgotOpen && (
          <div
            className={`rounded-[1.5rem] border px-4 py-3 text-sm ${
              dark
                ? 'border-border bg-surface-muted text-text'
                : 'border-border bg-surface-muted text-text'
            }`}
          >
            <p>{t.forgotPasswordHint}</p>
            {wa ? (
              <a
                href={wa}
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
        )}
      </div>
    )
  }

  // The form itself is the same in every theme — only the header,
  // the button color and the stage around it change.
  const formCard = (
    header: ReactNode,
    accent: string,
    footer?: ReactNode,
  ) => (
    <Card variant="glass" className="animate-fade-up relative w-full max-w-md p-6 sm:p-8">
      {header}
      {totpChallenge ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void submitTotp()
          }}
          className="space-y-5"
        >
          <div>
            <h2 className="text-lg font-extrabold text-text">
              {t.twoFactorLoginTitle}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted">
              {t.twoFactorLoginBody}
            </p>
          </div>
          <Field label={t.twoFactorCodeLabel}>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              dir="ltr"
              maxLength={20}
              placeholder="123456"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="ltr text-center text-lg font-bold tracking-[0.3em]"
            />
          </Field>
          {error && (
            <div role="alert" className="rounded-[1.5rem] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-soft-text">
              {error}
            </div>
          )}
          <Button
            type="submit"
            className="w-full text-base font-extrabold shadow-lg"
            style={{ backgroundColor: accent, color: readableTextOn(accent) }}
            disabled={busy}
          >
            {busy ? t.loggingIn : t.twoFactorLoginBtn}
          </Button>
          <button
            type="button"
            onClick={() => {
              setTotpChallenge(null)
              setTotpCode('')
              setError(null)
            }}
            className="inline-flex min-h-12 w-full items-center justify-center text-sm font-semibold text-muted underline-offset-4 hover:underline"
          >
            {t.twoFactorLoginBack}
          </button>
        </form>
      ) : (
      <form onSubmit={submit} className="space-y-5">
        <Field label={t.loginIdentifier} hint={t.loginIdentifierHint} error={errors.email?.message}>
          <Input
            type="text" inputMode="text" dir="ltr" placeholder="01012345678"
            autoComplete="username"
            required
            className="ltr text-left"
            {...register('email')}
          />
        </Field>
        {passwordField(true)}

        {error && (
          <div role="alert" className="rounded-[1.5rem] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-soft-text">
            {error}
          </div>
        )}

        <Button
          type="submit"
          className="w-full text-base font-extrabold shadow-lg"
          style={{ backgroundColor: accent, color: readableTextOn(accent) }}
          disabled={busy}
        >
          <LogIn className="h-4 w-4" />
          {busy ? t.loggingIn : t.loginButton}
        </Button>
        {forgotRow(true)}
      </form>
      )}
      {footer}
    </Card>
  )

  const poweredBy = (
    <p className="mt-6 text-center text-xs text-faint">{t.orgPoweredBy}</p>
  )

  // Still resolving ?org=… — never flash the wrong identity.
  if (identity === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Spinner />
      </div>
    )
  }

  const org = identity?.organization ?? null
  const theme = resolveLoginTheme(org)

  if (theme === 'cinematic') {
    return (
      <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-10">
        <span
          className="cinema-word absolute top-6 start-0 whitespace-nowrap text-[96px] leading-none sm:text-[150px]"
          aria-hidden="true"
        >
          BE BRAND
        </span>
        {formCard(
          <div className="bb-hero mb-6 p-6 text-center">
            <span className="bb-logo-disc mx-auto h-24 w-24 p-1">
              <img
                src="/brand/teacher.jpg"
                alt={t.teacherName}
                className="h-full w-full rounded-full object-cover"
              />
            </span>
            <h1 className="mt-5 text-3xl font-black tracking-tight text-text">
              {t.appName}
              <span className="text-accent" aria-hidden="true">.</span>
            </h1>
            <p className="mt-1.5 text-sm text-muted">
              {org?.welcome_line || t.loginWelcomeSubtitle}
            </p>
          </div>,
          ACCENT_HEX,
          <p className="mt-6 text-center text-xs text-faint">
            {t.teacherTagline}
          </p>,
        )}
      </div>
    )
  }

  if (theme === 'lamp') {
    const colors = orgColors(org)
    const src = logoSrc(org?.logo_url)
    return (
      <div
        className="relative flex min-h-dvh flex-col items-center overflow-hidden px-4 transition-colors duration-700"
        style={{
          background:
            resolvedTheme === 'dark'
              ? lampOn
                ? 'radial-gradient(ellipse 90% 55% at 50% 0%, color-mix(in srgb, var(--peach) 45%, transparent), transparent 65%), var(--background)'
                : 'var(--lamp-dark-off)'
              : lampOn
                ? 'radial-gradient(ellipse 90% 55% at 50% 0%, color-mix(in srgb, var(--peach) 75%, transparent), transparent 65%), var(--background)'
                : 'var(--surface-muted)',
        }}
      >
        {/* The hanging lamp: cord, bulb, and a pull cord beside it.
            The cord handle is THE pull target (one button, one
            accessible name) — the bulb itself is not a button. Pull
            the cord and the light comes on with the form. */}
        <div className="relative flex flex-col items-center pt-0">
          <span className="h-24 w-px bg-muted/50" aria-hidden="true" />
          <span
            className="relative -mt-1 flex h-12 w-12 items-center justify-center rounded-full transition-all duration-500"
            style={{
              backgroundColor: lampOn ? 'var(--lamp-on)' : 'var(--border)',
              boxShadow: lampOn
                ? '0 0 60px 24px color-mix(in srgb, var(--peach) 80%, transparent)'
                : 'none',
            }}
            aria-hidden="true"
          >
            <Lightbulb
              className={`h-6 w-6 ${lampOn ? 'text-lamp-icon' : 'text-faint'}`}
            />
          </span>
          <button
            type="button"
            onClick={() => setLampOn((v) => !v)}
            aria-label={t.orgLampPull}
            className="mt-0 flex min-h-12 min-w-12 flex-col items-center"
          >
            <span className="h-10 w-px bg-muted/50" aria-hidden="true" />
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface text-[10px] text-muted transition-transform active:translate-y-1"
              aria-hidden="true"
            >
              ↓
            </span>
          </button>
        </div>

        <p className="mt-6 text-center text-lg font-bold text-text">
          {lampOn ? t.orgLampOnHint : t.orgLampPullHint}
        </p>
        {org?.welcome_line && lampOn && (
          <p className="mt-1 text-center text-sm text-muted">
            {org.welcome_line}
          </p>
        )}

        <div
          className={`mt-8 flex w-full justify-center transition-all duration-500 ${
            lampOn
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-4 opacity-0'
          }`}
        >
          {lampOn &&
            formCard(
              <div className="mb-6 text-center">
                {src ? (
                  <span className="bb-logo-disc mx-auto h-24 w-24 p-1">
                    <img
                      src={src}
                      alt={org?.name ?? ''}
                      className="h-full w-full rounded-full object-cover"
                      style={{ border: `2px solid ${colors.primary}` }}
                    />
                  </span>
                ) : (
                  <span
                    className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-black"
                    style={{
                      backgroundColor: colors.primary,
                      color: readableTextOn(colors.primary),
                    }}
                    aria-hidden="true"
                  >
                    {(org?.name ?? 'B').trim().charAt(0)}
                  </span>
                )}
                <h1 className="mt-5 break-words text-2xl font-black tracking-tight text-text">
                  {org?.name ?? t.orgFallbackName}
                </h1>
                <p className="mt-1.5 text-sm text-muted">
                  {org?.welcome_line || t.orgLoginOrgHint.replace('{org}', org?.name ?? '')}
                </p>
              </div>,
              colors.primary,
              poweredBy,
            )}
        </div>
        {!lampOn && (
          <p className="mt-6 text-center text-xs text-faint">
            {org?.name ?? ''} · {t.orgPoweredBy}
          </p>
        )}
      </div>
    )
  }

  if (theme === 'branded' && org) {
    const colors = orgColors(org)
    const src = logoSrc(org.logo_url)
    return (
      <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-10">
        <div
          className="pointer-events-none absolute -top-24 start-1/4 h-80 w-80 rounded-full opacity-20 blur-3xl"
          style={{ backgroundColor: colors.primary }}
          aria-hidden="true"
        />
        <div className="relative w-full max-w-md">
          <div className="rounded-[2rem] border border-border bg-surface p-8 shadow-[0_24px_48px_-24px_rgba(73,66,108,0.35)]">
            <div className="mb-6 text-center">
              {src ? (
                <span className="bb-logo-disc mx-auto h-24 w-24 p-1">
                  <img
                    src={src}
                    alt={org.name}
                    className="h-full w-full rounded-full object-cover"
                  />
                </span>
              ) : (
                <span
                  className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-black"
                  style={{
                    backgroundColor: colors.primary,
                    color: readableTextOn(colors.primary),
                  }}
                  aria-hidden="true"
                >
                  {org.name.trim().charAt(0)}
                </span>
              )}
              <h1
                className="mt-5 break-words text-3xl font-black tracking-tight"
                style={{
                  color: ensureContrast(
                    colors.primary,
                    resolvedTheme === 'dark' ? SURFACE_HEX.dark : SURFACE_HEX.light,
                  ),
                }}
              >
                {org.name}
              </h1>
              <p className="mt-1.5 text-sm text-muted">
                {org.welcome_line ||
                  t.orgLoginOrgHint.replace('{org}', org.name)}
              </p>
            </div>
            {totpChallenge ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void submitTotp()
                }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-lg font-extrabold text-text">
                    {t.twoFactorLoginTitle}
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    {t.twoFactorLoginBody}
                  </p>
                </div>
                <Field label={t.twoFactorCodeLabel}>
                  <Input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    dir="ltr"
                    maxLength={20}
                    placeholder="123456"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="ltr text-center text-lg font-bold tracking-[0.3em]"
                  />
                </Field>
                {error && (
                  <div role="alert" className="rounded-[1.5rem] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-soft-text">
                    {error}
                  </div>
                )}
                <Button
                  type="submit"
                  className="w-full text-base font-extrabold shadow-lg"
                  style={{
                    backgroundColor: colors.primary,
                    color: readableTextOn(colors.primary),
                  }}
                  disabled={busy}
                >
                  {busy ? t.loggingIn : t.twoFactorLoginBtn}
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setTotpChallenge(null)
                    setTotpCode('')
                    setError(null)
                  }}
                  className="inline-flex min-h-12 w-full items-center justify-center text-sm font-semibold text-muted underline-offset-4 hover:underline"
                >
                  {t.twoFactorLoginBack}
                </button>
              </form>
            ) : (
            <form onSubmit={submit} className="space-y-4">
              <Field label={t.loginIdentifier} hint={t.loginIdentifierHint} error={errors.email?.message}>
                <Input
                  type="text" inputMode="text" dir="ltr" placeholder="01012345678"
                  autoComplete="username"
                  required
                  className="ltr text-left"
                  {...register('email')}
                />
              </Field>
              {passwordField(false)}
              {error && (
                <div role="alert" className="rounded-[1.5rem] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-soft-text">
                  {error}
                </div>
              )}
              <Button
                type="submit"
                className="w-full text-base font-extrabold shadow-lg"
                style={{
                  backgroundColor: colors.primary,
                  color: readableTextOn(colors.primary),
                }}
                disabled={busy}
              >
                <LogIn className="h-4 w-4" />
                {busy ? t.loggingIn : t.loginButton}
              </Button>
              {forgotRow(false)}
            </form>
            )}
            <p className="mt-6 text-center text-xs text-faint">
              {t.orgPoweredBy}
            </p>
          </div>
        </div>
      </div>
    )
  }

  // Neutral platform login — no org in the link (or unknown slug).
  // Warm-light platform identity (cream/peach/purple).
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-10">
      {/* No BE BRAND wordmark here: generic entry stays neutral
          (white-label rule) — warm platform identity only. */}
      {formCard(
        <div className="mb-6 text-center">
          <span
            className="bb-glow mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-accent text-2xl font-black text-on-accent"
            aria-hidden="true"
          >
            BE
          </span>
          <h1 className="mt-5 text-3xl font-black tracking-tight text-text">
            {t.loginTitle}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            {t.loginWelcomeSubtitle}
          </p>
        </div>,
        ACCENT_HEX,
        poweredBy,
      )}
    </div>
  )
}
