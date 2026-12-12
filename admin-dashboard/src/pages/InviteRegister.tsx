/**
 * Public invite registration (internals wave) — /invite/:token.
 *
 * The teacher sends each student a unique WhatsApp invite link
 * (Phase 18 backend); the student opens it with NO account, sees
 * whose group it is, registers their data, and is auto-enrolled.
 * Backend contract (backend/app/routers/teacher.py, public_router):
 *   GET  /invites/{token}        -> { organization_name, group_name,
 *                                     grade_level, student_name,
 *                                     expires_at }
 *   POST /invites/{token}/redeem -> 201 { student_id, full_name,
 *                                     group_id, group_name, status }
 *   404 = wrong token, 410 = used / revoked / expired (one-shot).
 *
 * Student-facing, so it wears the cinematic black/red identity
 * (student-cinema token scope — inputs stay visible on the dark
 * surface, the white-on-white login bug cannot recur here) and is
 * mobile-first: one column, >=48px targets, Arabic first.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Link2Off, TriangleAlert } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { apiErrorLabel, fmt, gradeLabel, useLang } from '../lib/i18n'
import { Button, Card, Field, Input, Spinner } from '../components/ui'

interface PublicInvite {
  organization_name: string | null
  group_name: string | null
  grade_level: string | null
  student_name: string | null
  expires_at: string | null
}

interface RedeemResult {
  student_id: string
  full_name: string
  group_id: string
  group_name: string | null
  status: string
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; invite: PublicInvite }
  | { kind: 'invalid' }
  | { kind: 'gone' }
  | { kind: 'error' }

/** Egyptian mobile: 01[0125] + 8 digits; accepts +20 / spaces. */
export function normalizeEgyptianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '')
  const local = digits.startsWith('+20')
    ? `0${digits.slice(3)}`
    : digits.startsWith('0020')
      ? `0${digits.slice(4)}`
      : digits
  return /^01[0125]\d{8}$/.test(local) ? local : null
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="student-cinema min-h-dvh bg-background px-4 py-8 text-text sm:py-12">
      <div className="mx-auto w-full max-w-md">
        <p className="text-center text-3xl font-black tracking-tight">
          BE BRAND<span className="text-accent">.</span>
        </p>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  )
}

export default function InviteRegister() {
  const { t } = useLang()
  const { token } = useParams<{ token: string }>()
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [errors, setErrors] = useState<{
    name?: string
    phone?: string
    parentPhone?: string
  }>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<RedeemResult | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!token) {
      setState({ kind: 'invalid' })
      return
    }
    setState({ kind: 'loading' })
    try {
      const invite = await api<PublicInvite>(
        `/invites/${encodeURIComponent(token)}`,
      )
      setState({ kind: 'ready', invite })
      if (invite.student_name) setName(invite.student_name)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'invalid' })
      } else if (err instanceof ApiError && err.status === 410) {
        setState({ kind: 'gone' })
      } else {
        setState({ kind: 'error' })
      }
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!token || state.kind !== 'ready' || busy) return
    const found: typeof errors = {}
    if (name.trim().length < 2) found.name = t.inviteNameRequired
    const phoneNorm = phone.trim() ? normalizeEgyptianPhone(phone) : null
    if (phone.trim() && !phoneNorm) found.phone = t.invitePhoneInvalid
    const parentNorm = parentPhone.trim()
      ? normalizeEgyptianPhone(parentPhone)
      : null
    if (parentPhone.trim() && !parentNorm) {
      found.parentPhone = t.invitePhoneInvalid
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    setSubmitError(null)
    try {
      const result = await api<RedeemResult>(
        `/invites/${encodeURIComponent(token)}/redeem`,
        {
          method: 'POST',
          body: {
            full_name: name.trim(),
            phone: phoneNorm,
            parent_phone: parentNorm,
          },
        },
      )
      setDone(result)
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setState({ kind: 'gone' })
      } else if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'invalid' })
      } else {
        setSubmitError(
          err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Shell>
        <Card className="p-6 text-center">
          <CheckCircle2
            className="mx-auto h-14 w-14 text-success"
            aria-hidden="true"
          />
          <h1 className="mt-4 text-2xl font-extrabold">{t.inviteSuccessTitle}</h1>
          <p className="mt-2 leading-7 text-muted">
            {fmt(t.inviteSuccessBody, { group: done.group_name ?? '' })}
          </p>
          <Link
            to="/login"
            className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-accent px-6 py-3 font-bold text-white hover:bg-accent-strong"
          >
            {t.loginTitle}
          </Link>
        </Card>
      </Shell>
    )
  }

  if (state.kind === 'loading') {
    return (
      <Shell>
        <Card className="p-6">
          <Spinner />
        </Card>
      </Shell>
    )
  }

  if (state.kind === 'invalid' || state.kind === 'gone') {
    const gone = state.kind === 'gone'
    return (
      <Shell>
        <Card className="p-6 text-center">
          <Link2Off className="mx-auto h-14 w-14 text-danger" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-extrabold">
            {gone ? t.inviteGoneTitle : t.inviteInvalidTitle}
          </h1>
          <p className="mt-2 leading-7 text-muted">
            {gone ? t.inviteGoneBody : t.inviteInvalidBody}
          </p>
        </Card>
      </Shell>
    )
  }

  if (state.kind === 'error') {
    return (
      <Shell>
        <Card className="p-6 text-center">
          <TriangleAlert
            className="mx-auto h-14 w-14 text-warning"
            aria-hidden="true"
          />
          <p className="mt-4 leading-7 text-muted">{t.inviteLoadError}</p>
          <Button className="mt-5 w-full" onClick={() => void load()}>
            {t.retry}
          </Button>
        </Card>
      </Shell>
    )
  }

  const { invite } = state
  return (
    <Shell>
      <Card className="p-6">
        <h1 className="text-2xl font-extrabold leading-9">
          {t.inviteWelcomeTitle}
        </h1>
        <p className="mt-1.5 leading-7 text-muted">{t.inviteSubtitle}</p>
        <p className="mt-4 rounded-xl bg-accent-soft px-4 py-3 font-semibold leading-7 text-accent-soft-text">
          {fmt(t.inviteGroupLine, {
            org: invite.organization_name ?? 'Be Brand',
            group: invite.group_name ?? '—',
            grade: gradeLabel(t, invite.grade_level),
          })}
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <Field label={t.inviteName} required error={errors.name}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.inviteNamePlaceholder}
              autoComplete="name"
              maxLength={120}
            />
          </Field>
          <Field
            label={t.invitePhone}
            hint={t.invitePhoneHint}
            error={errors.phone}
          >
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              autoComplete="tel"
              placeholder="01xxxxxxxxx"
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <Field
            label={t.inviteParentPhone}
            hint={t.invitePhoneHint}
            error={errors.parentPhone}
          >
            <Input
              value={parentPhone}
              onChange={(e) => setParentPhone(e.target.value)}
              inputMode="tel"
              placeholder="01xxxxxxxxx"
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          {submitError && (
            <p
              role="alert"
              className="rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-medium leading-6 text-danger"
            >
              {submitError}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy} className="w-full">
            {busy ? t.inviteSubmitting : t.inviteSubmit}
          </Button>
        </form>
      </Card>
    </Shell>
  )
}
