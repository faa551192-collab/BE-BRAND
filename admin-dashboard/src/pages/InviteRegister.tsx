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
 * Student-facing, so it wears the warm-light identity (cream
 * surface, peach hero, purple capsule — inputs stay visible on
 * the light surface) and is mobile-first: one column, >=48px
 * targets, Arabic first.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Link2Off, TriangleAlert } from 'lucide-react'
import { ApiError } from '../lib/api'
import { usePublicInvite, useRedeemInvite, type InviteRedeemResult, type PublicInvite } from '../lib/queries-student'
import { apiErrorLabel, fmt, gradeLabel, useLang } from '../lib/i18n'
import { Button, Card, Field, Input, Spinner } from '../components/ui'
import {
  ConsentFields,
  ConsentTextBlock,
  type ConsentFieldValues,
} from '../components/Consent'

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; invite: PublicInvite }
  | { kind: 'invalid' }
  | { kind: 'gone' }
  | { kind: 'error' }

interface FormValues {
  name: string
  phone: string
  parentPhone: string
}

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

function Shell({
  orgName,
  children,
}: {
  orgName?: string | null
  children: ReactNode
}) {
  const { t } = useLang()
  return (
    <div className="min-h-dvh bg-background px-4 py-8 text-text sm:py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="bb-hero p-6 text-center">
          {orgName ? (
            <p className="break-words text-2xl font-black tracking-tight text-text">
              {orgName}
            </p>
          ) : (
            <span
              className="bb-glow mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent text-xl font-black text-on-accent"
              aria-hidden="true"
            >
              BE
            </span>
          )}
        </div>
        <div className="mt-6">{children}</div>
        <p className="mt-6 text-center text-xs text-faint">{t.orgPoweredBy}</p>
      </div>
    </div>
  )
}

export default function InviteRegister() {
  const { t } = useLang()
  const { token } = useParams<{ token: string }>()
  const inviteQ = usePublicInvite(token)
  const redeem = useRedeemInvite(token)
  const [done, setDone] = useState<InviteRedeemResult | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  // A redeem 410/404 flips the page to gone/invalid, as before.
  const [redeemGone, setRedeemGone] = useState<'gone' | 'invalid' | null>(null)
  // Launch blocker: guardian consent (name/relationship/accept/
  // WhatsApp opt-in; the parent-phone field above is the guardian
  // phone, so it is asked once).
  const [consentValues, setConsentValues] = useState<ConsentFieldValues>({
    guardianName: '',
    guardianPhone: '',
    relationship: '',
    accepted: false,
    whatsappOptIn: false,
  })
  const [consentErrors, setConsentErrors] = useState<
    Partial<Record<keyof ConsentFieldValues, string>>
  >({})

  const schema = useMemo(
    () =>
      z.object({
        name: z
          .string()
          .refine((v) => v.trim().length >= 2, t.inviteNameRequired),
        phone: z
          .string()
          .refine(
            (v) => !v.trim() || normalizeEgyptianPhone(v) !== null,
            t.invitePhoneInvalid,
          ),
        parentPhone: z
          .string()
          .refine(
            (v) => normalizeEgyptianPhone(v) !== null,
            t.consentGuardianPhoneRequired,
          ),
      }),
    [t],
  )
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', phone: '', parentPhone: '' },
  })

  // Prefill the name the teacher registered for this invite.
  const inviteName = inviteQ.data?.student_name
  useEffect(() => {
    if (inviteName) setValue('name', inviteName)
  }, [inviteName, setValue])

  const state: LoadState = redeemGone
    ? { kind: redeemGone }
    : !token
      ? { kind: 'invalid' }
      : inviteQ.isPending
        ? { kind: 'loading' }
        : inviteQ.isError
          ? inviteQ.error instanceof ApiError && inviteQ.error.status === 404
            ? { kind: 'invalid' }
            : inviteQ.error instanceof ApiError && inviteQ.error.status === 410
              ? { kind: 'gone' }
              : { kind: 'error' }
          : { kind: 'ready', invite: inviteQ.data }

  const busy = redeem.isPending
  const submit = handleSubmit((values) => {
    if (!token || state.kind !== 'ready' || busy) return
    const guardianPhone = normalizeEgyptianPhone(values.parentPhone)
    const nextErrors: typeof consentErrors = {}
    if (consentValues.guardianName.trim().length < 2) {
      nextErrors.guardianName = t.consentGuardianNameRequired
    }
    if (!consentValues.accepted) {
      nextErrors.accepted = t.consentAcceptRequired
    }
    setConsentErrors(nextErrors)
    if (Object.keys(nextErrors).length || !guardianPhone) return
    setSubmitError(null)
    redeem.mutate(
      {
        full_name: values.name.trim(),
        phone: values.phone.trim()
          ? normalizeEgyptianPhone(values.phone)
          : null,
        parent_phone: guardianPhone,
        guardian_name: consentValues.guardianName.trim(),
        guardian_phone: guardianPhone,
        relationship: consentValues.relationship.trim() || null,
        consent_version: state.invite.consent.version,
        consent_accepted: true,
        whatsapp_opt_in: consentValues.whatsappOptIn,
      },
      {
        onSuccess: (result) => setDone(result),
        onError: (err) => {
          if (err instanceof ApiError && err.status === 410) {
            setRedeemGone('gone')
          } else if (err instanceof ApiError && err.status === 404) {
            setRedeemGone('invalid')
          } else if (
            err instanceof ApiError &&
            err.code === 'consent_version_stale'
          ) {
            setSubmitError(t.consentStaleError)
            void inviteQ.refetch()
          } else {
            setSubmitError(
              err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
            )
          }
        },
      },
    )
  })

  if (done) {
    return (
      <Shell orgName={inviteQ.data?.organization_name}>
        <Card className="p-6 text-center">
          <CheckCircle2
            className="mx-auto h-14 w-14 text-success"
            aria-hidden="true"
          />
          <h1 className="mt-4 text-2xl font-extrabold">{t.inviteSuccessTitle}</h1>
          <p className="mt-2 break-words leading-7 text-muted">
            {fmt(t.inviteSuccessBody, { group: done.group_name ?? '' })}
          </p>
          <Link
            to="/login"
            className="bb-capsule bb-glow mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-6 py-3 font-bold text-on-accent transition hover:bg-accent-strong"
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
          <Link2Off className="mx-auto h-14 w-14 text-danger-text" aria-hidden="true" />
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
          <h1 className="mt-4 text-xl font-extrabold leading-8">{t.inviteLoadError}</h1>
          <Button className="mt-5 w-full" onClick={() => void inviteQ.refetch()}>
            {t.retry}
          </Button>
        </Card>
      </Shell>
    )
  }

  const { invite } = state
  return (
    <Shell orgName={invite.organization_name}>
      <Card className="p-6">
        <h1 className="text-2xl font-extrabold leading-9">
          {t.inviteWelcomeTitle}
        </h1>
        <p className="mt-1.5 leading-7 text-muted">{t.inviteSubtitle}</p>
        <p className="mt-4 break-words rounded-[1.5rem] bg-accent-soft px-4 py-3 font-semibold leading-7 text-accent-soft-text">
          {fmt(t.inviteGroupLine, {
            org: invite.organization_name ?? '—',
            group: invite.group_name ?? '—',
            grade: gradeLabel(t, invite.grade_level),
          })}
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <Field label={t.inviteName} required error={errors.name?.message}>
            <Input
              placeholder={t.inviteNamePlaceholder}
              autoComplete="name"
              maxLength={120}
              {...register('name')}
            />
          </Field>
          <Field
            label={t.invitePhone}
            hint={t.invitePhoneHint}
            error={errors.phone?.message}
          >
            <Input
              inputMode="tel"
              autoComplete="tel"
              placeholder="01xxxxxxxxx"
              dir="ltr"
              className="ltr text-left"
              {...register('phone')}
            />
          </Field>
          <Field
            label={t.inviteParentPhone}
            required
            hint={t.invitePhoneHint}
            error={errors.parentPhone?.message}
          >
            <Input
              inputMode="tel"
              placeholder="01xxxxxxxxx"
              dir="ltr"
              className="ltr text-left"
              {...register('parentPhone')}
            />
          </Field>
          <div className="space-y-4 border-t border-border pt-4">
            <ConsentTextBlock consent={invite.consent} />
            <ConsentFields
              values={consentValues}
              onChange={setConsentValues}
              errors={consentErrors}
              showPhone={false}
            />
          </div>
          {submitError && (
            <p
              role="alert"
              className="rounded-[1.5rem] border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-medium leading-6 text-danger-soft-text"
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
