import { useMemo, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Lightbulb, LogIn } from 'lucide-react'
import { landingPathFor, useAuth } from '../lib/auth'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { ApiError } from '../lib/api'
import { loadLastRoute } from '../lib/phase23a' // Phase 23A
import { whatsappUrl } from '../lib/whatsapp'
import { Button, Card, Field, Input, Spinner } from '../components/ui'
import { logoSrc, orgColors, resolveLoginTheme } from '../lib/whiteLabel'
import { useLoginIdentity } from '../lib/queries-student'

/**
 * Login (Phase 22B, white label) — the page reads the org from the
 * link BEFORE rendering (?org=<slug>), so each teacher's students
 * see their own identity:
 * - 'cinematic' — Be Brand's own cinema login (teacher photo + BE
 *   BRAND wordmark). ONLY for the brand org; no other org ever
 *   renders it (the backend rejects 'cinematic' for them).
 * - 'branded' — the org's own logo, name, welcome line and colors.
 * - 'lamp' — the pull-lamp login (an ADDITIONAL theme, not a
 *   replacement: the cinematic login stays; the final call on
 *   replacing it is still OPEN for the owner). Dark stage, a hanging
 *   lamp; pull the cord and the light comes on with the form.
 * - 'neutral' — no org in the link (or an unknown slug): a plain
 *   platform login, no teacher's identity.
 */
export default function Login() {
  const { t, toggle: toggleLang } = useLang()
  const { login } = useAuth()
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

  const schema = useMemo(
    () =>
      z.object({
        email: z.string().trim().min(1, t.fieldRequired).email(t.loginEmailInvalid),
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
      const me = await login(values.email.trim(), values.password)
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

  // Step 5: password field with show/hide toggle (dark card + light
  // branded card share it).
  const passwordField = (dark: boolean) => (
    <Field label={t.password} error={errors.password?.message}>
      <div className="relative">
        <Input
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          required
          dir="ltr"
          className={
            dark
              ? 'ltr border-white/30 bg-white/10 pe-12 text-left text-white placeholder:text-zinc-400 focus:border-[#e8112d]'
              : 'ltr pe-12 text-left'
          }
          {...register('password')}
        />
        <button
          type="button"
          onClick={() => setShowPassword((v) => !v)}
          aria-label={showPassword ? t.hidePassword : t.showPassword}
          aria-pressed={showPassword}
          title={showPassword ? t.hidePassword : t.showPassword}
          className={`absolute end-0 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full ${
            dark ? 'text-zinc-300 hover:text-white' : 'text-zinc-600 hover:text-zinc-900'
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
              dark ? 'text-zinc-100' : 'text-zinc-700'
            }`}
          >
            {t.forgotPassword}
          </button>
          <button
            type="button"
            onClick={toggleLang}
            className={`inline-flex min-h-12 items-center px-1 text-sm font-semibold underline-offset-4 hover:underline ${
              dark ? 'text-zinc-100' : 'text-zinc-700'
            }`}
          >
            {t.language}
          </button>
        </div>
        {forgotOpen && (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm ${
              dark
                ? 'border-white/25 bg-white/10 text-zinc-100'
                : 'border-black/15 bg-zinc-50 text-zinc-800'
            }`}
          >
            <p>{t.forgotPasswordHint}</p>
            {wa ? (
              <a
                href={wa}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex min-h-12 items-center font-bold text-[#25d366] underline-offset-4 hover:underline"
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
    <Card variant="glass" className="animate-fade-up relative w-full max-w-md border-white/15 bg-[#141416] p-6 shadow-2xl sm:p-8">
      {header}
      <form onSubmit={submit} className="space-y-5">
        <Field label={t.email} error={errors.email?.message}>
          <Input
            type="email"
            placeholder="name@example.com"
            autoComplete="email"
            required
            dir="ltr"
            className="ltr border-white/30 bg-white/10 text-left text-white placeholder:text-zinc-400 focus:border-[#e8112d]"
            {...register('email')}
          />
        </Field>
        {passwordField(true)}

        {error && (
          <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        <Button
          type="submit"
          className="w-full text-base font-extrabold text-white shadow-lg"
          style={{ backgroundColor: accent }}
          disabled={busy}
        >
          <LogIn className="h-4 w-4" />
          {busy ? t.loggingIn : t.loginButton}
        </Button>
        {forgotRow(true)}
      </form>
      {footer}
    </Card>
  )

  const poweredBy = (
    <p className="mt-6 text-center text-xs text-zinc-400">{t.orgPoweredBy}</p>
  )

  // Still resolving ?org=… — never flash the wrong identity.
  if (identity === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0c]">
        <Spinner />
      </div>
    )
  }

  const org = identity?.organization ?? null
  const theme = resolveLoginTheme(org)

  if (theme === 'cinematic') {
    return (
      // `dark` scope: this page lives outside Layout, so the token
      // classes (labels, borders, surfaces) resolve to their dark values.
      <div className="dark relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0a0a0c] px-4 py-10">
        <span
          className="cinema-word absolute top-6 start-0 whitespace-nowrap text-[96px] leading-none sm:text-[150px]"
          aria-hidden="true"
        >
          BE BRAND
        </span>
        <div className="cinema-glow pointer-events-none absolute -top-24 start-1/4 h-80 w-80 rounded-full" aria-hidden="true" />
        <div className="cinema-glow pointer-events-none absolute -bottom-32 end-0 h-80 w-80 rounded-full" aria-hidden="true" />

        {formCard(
          <div className="mb-6 text-center">
            <img
              src="/brand/teacher.jpg"
              alt={t.teacherName}
              className="bb-glow mx-auto h-20 w-20 rounded-full object-cover ring-2 ring-[#e8112d] ring-offset-4 ring-offset-[#141416]"
            />
            <h1 className="mt-5 text-3xl font-black tracking-tight text-white">
              {t.appName}
              <span className="text-[#e8112d]" aria-hidden="true">.</span>
            </h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              {org?.welcome_line || t.loginWelcomeSubtitle}
            </p>
          </div>,
          '#e8112d',
          <p className="mt-6 text-center text-xs text-zinc-400">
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
        className="dark relative flex min-h-screen flex-col items-center overflow-hidden px-4 transition-colors duration-700"
        style={{
          background: lampOn
            ? 'radial-gradient(ellipse 90% 55% at 50% 0%, rgba(251,191,36,0.28), transparent 65%), #171208'
            : '#08080a',
        }}
      >
        {/* The hanging lamp: cord, bulb, and a pull cord beside it.
            The cord handle is THE pull target (one button, one
            accessible name) — the bulb itself is not a button. Pull
            the cord and the light comes on with the form. */}
        <div className="relative flex flex-col items-center pt-0">
          <span className="h-24 w-px bg-zinc-600" aria-hidden="true" />
          <span
            className="relative -mt-1 flex h-12 w-12 items-center justify-center rounded-full transition-all duration-500"
            style={{
              backgroundColor: lampOn ? '#fde68a' : '#27272a',
              boxShadow: lampOn
                ? '0 0 60px 24px rgba(252,211,77,0.55)'
                : 'none',
            }}
            aria-hidden="true"
          >
            <Lightbulb
              className={`h-6 w-6 ${lampOn ? 'text-amber-900' : 'text-zinc-500'}`}
            />
          </span>
          <button
            type="button"
            onClick={() => setLampOn((v) => !v)}
            aria-label={t.orgLampPull}
            className="mt-0 flex min-h-12 min-w-12 flex-col items-center"
          >
            <span className="h-10 w-px bg-zinc-600" aria-hidden="true" />
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-500 bg-zinc-800 text-[10px] text-zinc-300 transition-transform active:translate-y-1"
              aria-hidden="true"
            >
              ↓
            </span>
          </button>
        </div>

        <p className="mt-6 text-center text-lg font-bold text-zinc-200">
          {lampOn ? t.orgLampOnHint : t.orgLampPullHint}
        </p>
        {org?.welcome_line && lampOn && (
          <p className="mt-1 text-center text-sm text-zinc-400">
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
                  <img
                    src={src}
                    alt={org?.name ?? ''}
                    className="mx-auto h-20 w-20 rounded-full object-cover"
                    style={{ border: `2px solid ${colors.primary}` }}
                  />
                ) : (
                  <span
                    className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-black text-white"
                    style={{ backgroundColor: colors.primary }}
                    aria-hidden="true"
                  >
                    {(org?.name ?? 'B').trim().charAt(0)}
                  </span>
                )}
                <h1 className="mt-5 text-2xl font-black tracking-tight text-white">
                  {org?.name ?? t.appName}
                </h1>
                <p className="mt-1.5 text-sm text-zinc-400">
                  {org?.welcome_line || t.orgLoginOrgHint.replace('{org}', org?.name ?? '')}
                </p>
              </div>,
              colors.primary,
              poweredBy,
            )}
        </div>
        {!lampOn && (
          <p className="mt-6 text-center text-xs text-zinc-500">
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
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#faf9f7] px-4 py-10">
        <div
          className="pointer-events-none absolute -top-24 start-1/4 h-80 w-80 rounded-full opacity-20 blur-3xl"
          style={{ backgroundColor: colors.primary }}
          aria-hidden="true"
        />
        <div className="relative w-full max-w-md">
          <div className="rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.28)]">
            <div className="mb-6 text-center">
              {src ? (
                <img
                  src={src}
                  alt={org.name}
                  className="mx-auto h-20 w-20 rounded-full object-cover"
                />
              ) : (
                <span
                  className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-black text-white"
                  style={{ backgroundColor: colors.primary }}
                  aria-hidden="true"
                >
                  {org.name.trim().charAt(0)}
                </span>
              )}
              <h1
                className="mt-5 text-3xl font-black tracking-tight"
                style={{ color: colors.primary }}
              >
                {org.name}
              </h1>
              <p className="mt-1.5 text-sm text-zinc-500">
                {org.welcome_line ||
                  t.orgLoginOrgHint.replace('{org}', org.name)}
              </p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <Field label={t.email} error={errors.email?.message}>
                <Input
                  type="email"
                  placeholder="name@example.com"
                  autoComplete="email"
                  required
                  dir="ltr"
                  className="ltr text-left"
                  {...register('email')}
                />
              </Field>
              {passwordField(false)}
              {error && (
                <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              <Button
                type="submit"
                className="w-full text-base font-extrabold text-white shadow-lg"
                style={{ backgroundColor: colors.primary }}
                disabled={busy}
              >
                <LogIn className="h-4 w-4" />
                {busy ? t.loggingIn : t.loginButton}
              </Button>
              {forgotRow(false)}
            </form>
            <p className="mt-6 text-center text-xs text-zinc-400">
              {t.orgPoweredBy}
            </p>
          </div>
        </div>
      </div>
    )
  }

  // Neutral platform login — no org in the link (or unknown slug).
  // Be Brand black/red identity; `dark` scope so token labels/borders
  // resolve to their light-on-dark values (without it the heading
  // and labels rendered dark-on-dark / white-on-white).
  return (
    <div className="dark relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0a0a0c] px-4 py-10">
      {/* No BE BRAND wordmark here: generic entry stays neutral
          (white-label rule) — black/red platform identity only. */}
      <div className="cinema-glow pointer-events-none absolute -top-24 start-1/4 h-80 w-80 rounded-full" aria-hidden="true" />
      {formCard(
        <div className="mb-6 text-center">
          <span
            className="bb-glow mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#e8112d] text-2xl font-black text-white ring-2 ring-white/20 ring-offset-4 ring-offset-[#141416]"
            aria-hidden="true"
          >
            BE
          </span>
          <h1 className="mt-5 text-3xl font-black tracking-tight text-white">
            {t.loginTitle}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-zinc-300">
            {t.loginWelcomeSubtitle}
          </p>
        </div>,
        '#e8112d',
        poweredBy,
      )}
    </div>
  )
}
