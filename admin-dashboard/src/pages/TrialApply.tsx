/**
 * Public teacher trial application — /apply (owner decision
 * Dec 13, 22:47 EET). The free month is by application only: the
 * teacher applies with identity details, the platform owner
 * approves/rejects from the Super Admin queue, and approval opens
 * the org + account + unlimited trial month. The applicant picks
 * their login password here; it only becomes usable on approval.
 * Submission shows a one-time tracking code for the status check
 * on this same page. No account is created by applying.
 */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Clock3, Copy, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import {
  checkTrialStatus,
  submitTrialApplication,
  type TrialStatus,
} from '../lib/trialApplications'
import { Button, Card, Field, Input, Textarea } from '../components/ui'

const GRADE_OPTIONS = [
  { value: 'prep1', labelKey: 'gradePrep1' },
  { value: 'prep2', labelKey: 'gradePrep2' },
  { value: 'prep3', labelKey: 'gradePrep3' },
  { value: 'primary', labelKey: 'gradePrimaryStage' },
  { value: 'secondary', labelKey: 'gradeSecondaryStage' },
] as const

export default function TrialApply() {
  const { t } = useLang()
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    password: '',
    subject: '',
    area: '',
    student_count: '',
    identity_note: '',
    org_name: '',
    website: '', // honeypot — stays empty for real applicants
  })
  const [grades, setGrades] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<{
    id: string
    status_token: string
  } | null>(null)

  const [checkId, setCheckId] = useState('')
  const [checkToken, setCheckToken] = useState('')
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [status, setStatus] = useState<TrialStatus | null>(null)

  const set = (key: keyof typeof form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const toggleGrade = (value: string) =>
    setGrades((g) =>
      g.includes(value) ? g.filter((x) => x !== value) : [...g, value],
    )

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (form.password.length < 10) {
      setError(t.trialPasswordHint)
      return
    }
    if (grades.length === 0) {
      setError(t.trialGrades)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await submitTrialApplication({
        full_name: form.full_name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || null,
        password: form.password,
        subject: form.subject.trim(),
        grades,
        area: form.area.trim(),
        student_count: Math.max(0, Number(form.student_count) || 0),
        identity_note: form.identity_note.trim(),
        org_name: form.org_name.trim() || null,
        website: form.website || null,
      })
      setSubmitted(res)
      setCheckId(res.id)
      setCheckToken(res.status_token)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? apiErrorLabel(t, err.message)
          : t.unknownError,
      )
    } finally {
      setBusy(false)
    }
  }

  const check = async (e: FormEvent) => {
    e.preventDefault()
    if (checking) return
    setChecking(true)
    setCheckError(null)
    setStatus(null)
    try {
      setStatus(await checkTrialStatus(checkId.trim(), checkToken.trim()))
    } catch (err) {
      setCheckError(
        err instanceof ApiError
          ? apiErrorLabel(t, err.message)
          : t.unknownError,
      )
    } finally {
      setChecking(false)
    }
  }

  const copyToken = async () => {
    if (!submitted) return
    try {
      await navigator.clipboard.writeText(
        `${t.trialApplicationId}: ${submitted.id}\n${t.trialStatusToken}: ${submitted.status_token}`,
      )
      toast.success(t.trialCopied)
    } catch {
      /* clipboard unavailable — the code stays visible to copy by hand */
    }
  }

  return (
    <div className="min-h-dvh bg-background px-4 py-8 text-text sm:py-12">
      <div className="mx-auto w-full max-w-xl">
        <div className="bb-hero p-6 text-center">
          <p className="text-3xl font-black tracking-tight text-text">
            BE BRAND<span className="text-accent">.</span>
          </p>
          <h1 className="mt-2 text-xl font-black">{t.trialApplyTitle}</h1>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            {t.trialApplyHint}
          </p>
        </div>

        {submitted ? (
          <Card className="mt-6 p-5 text-center sm:p-6">
            <CheckCircle2 className="mx-auto h-12 w-12 text-accent" />
            <h2 className="mt-2 text-lg font-black">
              {t.trialSubmittedTitle}
            </h2>
            <p className="mt-1 text-sm text-muted">{t.trialSubmittedHint}</p>
            <div className="mt-4 space-y-2 rounded-2xl border border-border bg-surface-muted p-4 text-start text-sm">
              <p className="break-all">
                <span className="font-bold">{t.trialApplicationId}: </span>
                <bdi dir="ltr">{submitted.id}</bdi>
              </p>
              <p className="break-all">
                <span className="font-bold">{t.trialStatusToken}: </span>
                <bdi dir="ltr">{submitted.status_token}</bdi>
              </p>
            </div>
            <Button className="mt-4 min-h-12 w-full" onClick={copyToken}>
              <Copy className="h-5 w-5" /> {t.trialCopyToken}
            </Button>
          </Card>
        ) : (
          <Card className="mt-6 p-5 sm:p-6">
            <form onSubmit={submit} className="space-y-4">
              <Field label={t.trialFullName}>
                <Input
                  required
                  autoComplete="name"
                  value={form.full_name}
                  onChange={set('full_name')}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t.trialPhone}>
                  <Input
                    required
                    dir="ltr"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="01xxxxxxxxx"
                    value={form.phone}
                    onChange={set('phone')}
                  />
                </Field>
                <Field label={t.trialArea}>
                  <Input required value={form.area} onChange={set('area')} />
                </Field>
              </div>
              <Field label={t.trialEmail}>
                <Input
                  dir="ltr"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={set('email')}
                />
              </Field>
              <Field label={t.trialPassword} hint={t.trialPasswordHint}>
                <Input
                  required
                  dir="ltr"
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={set('password')}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t.trialSubject}>
                  <Input
                    required
                    value={form.subject}
                    onChange={set('subject')}
                  />
                </Field>
                <Field label={t.trialStudentCount}>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    max={100000}
                    inputMode="numeric"
                    value={form.student_count}
                    onChange={set('student_count')}
                  />
                </Field>
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-bold">
                  {t.trialGrades}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {GRADE_OPTIONS.map((g) => {
                    const active = grades.includes(g.value)
                    return (
                      <button
                        key={g.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleGrade(g.value)}
                        className={`min-h-12 rounded-full border px-4 text-sm font-bold transition ${
                          active
                            ? 'border-accent bg-accent text-on-accent'
                            : 'border-border bg-surface text-text'
                        }`}
                      >
                        {t[g.labelKey]}
                      </button>
                    )
                  })}
                </div>
              </fieldset>
              <Field label={t.trialOrgName}>
                <Input value={form.org_name} onChange={set('org_name')} />
              </Field>
              <Field label={t.trialIdentityNote} hint={t.trialIdentityHint}>
                <Textarea
                  required
                  rows={3}
                  value={form.identity_note}
                  onChange={set('identity_note')}
                />
              </Field>
              {/* Honeypot: hidden from people, filled by bots. */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
                value={form.website}
                onChange={set('website')}
              />
              {error && (
                <p role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger-soft-text">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                disabled={busy}
                className="min-h-12 w-full"
              >
                {busy ? t.trialSubmitting : t.trialSubmit}
              </Button>
            </form>
          </Card>
        )}

        <Card className="mt-6 p-5 sm:p-6">
          <h2 className="font-black">{t.trialCheckTitle}</h2>
          <p className="mt-1 text-sm text-muted">{t.trialCheckHint}</p>
          <form onSubmit={check} className="mt-4 space-y-4">
            <Field label={t.trialApplicationId}>
              <Input
                required
                dir="ltr"
                value={checkId}
                onChange={(e) => setCheckId(e.target.value)}
              />
            </Field>
            <Field label={t.trialStatusToken}>
              <Input
                required
                dir="ltr"
                value={checkToken}
                onChange={(e) => setCheckToken(e.target.value)}
              />
            </Field>
            {checkError && (
              <p role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger-soft-text">
                {checkError}
              </p>
            )}
            <Button
              type="submit"
              variant="secondary"
              disabled={checking}
              className="min-h-12 w-full"
            >
              {checking ? t.trialChecking : t.trialCheckBtn}
            </Button>
          </form>
          {status && (
            <div className="mt-4 rounded-2xl border border-border bg-surface-muted p-4 text-sm">
              {status.status === 'pending' && (
                <p className="flex items-center gap-2 font-bold">
                  <Clock3 className="h-5 w-5 shrink-0" />
                  {t.trialStatusPending}
                </p>
              )}
              {status.status === 'approved' && (
                <>
                  <p className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-accent" />
                    {t.trialStatusApproved}
                  </p>
                  {status.organization_name && (
                    <p className="mt-2 break-words font-black">
                      {status.organization_name}
                    </p>
                  )}
                  <Link
                    to="/login"
                    className="mt-3 inline-flex min-h-12 items-center font-black text-accent underline-offset-4 hover:underline"
                  >
                    {t.trialLoginNow}
                  </Link>
                </>
              )}
              {status.status === 'rejected' && (
                <>
                  <p className="flex items-center gap-2 font-bold">
                    <XCircle className="h-5 w-5 shrink-0 text-danger-text" />
                    {t.trialStatusRejected}
                  </p>
                  {status.rejection_reason && (
                    <p className="mt-2 break-words">
                      <span className="font-bold">
                        {t.trialRejectionReason}:{' '}
                      </span>
                      {status.rejection_reason}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </Card>

        <p className="mt-6 text-center">
          <Link
            to="/login"
            className="inline-flex min-h-12 items-center text-sm font-bold text-muted underline-offset-4 hover:underline"
          >
            {t.trialBackToLogin}
          </Link>
        </p>
      </div>
    </div>
  )
}
