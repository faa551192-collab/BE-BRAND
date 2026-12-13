/**
 * Guardian consent UI (launch blocker) — three capture points share
 * these pieces so the text/version/wording can never drift:
 *   - InviteRegister (public): ConsentFields in the form.
 *   - ParentHome: ParentConsentCard (grant / renew / withdraw).
 *   - StudentFileDialog (staff): StudentConsentSection (status,
 *     history, record in-person consent, owner/admin withdraw).
 * The consent TEXT comes from the backend (versioned there); this
 * file never hardcodes it.
 */
import { useState } from 'react'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '../lib/api'
import { fmt, useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import {
  useGrantConsent,
  useParentConsents,
  useRecordStudentConsent,
  useStaffWithdrawConsent,
  useStudentConsents,
  useWithdrawConsent,
  type ChildConsent,
  type ConsentStatus,
  type ConsentText,
  type GuardianConsent,
} from '../lib/launch'
import { ConfirmDialog } from './ConfirmDialog'
import { Badge, Button, Card, Field, Input, Spinner } from './ui'

export function ConsentTextBlock({ consent }: { consent: ConsentText }) {
  const { t, lang } = useLang()
  if (!consent) return null
  return (
    <div className="rounded-2xl border border-border bg-surface-muted/60 p-4">
      <p className="text-sm font-bold text-text">{t.consentTitle}</p>
      <p className="mt-2 text-sm leading-7 text-text">
        {lang === 'ar' ? consent.text_ar : consent.text_en}
      </p>
      <p className="mt-2 text-xs text-muted" dir="ltr">
        {fmt(t.consentVersionLabel, { version: consent.version })}
      </p>
    </div>
  )
}

export function ConsentStatusBadge({ status }: { status: ConsentStatus }) {
  const { t } = useLang()
  const map: Record<
    ConsentStatus,
    { tone: 'success' | 'warning' | 'danger'; label: string }
  > = {
    granted: { tone: 'success', label: t.consentStatusGranted },
    outdated: { tone: 'warning', label: t.consentStatusOutdated },
    withdrawn: { tone: 'danger', label: t.consentStatusWithdrawn },
    missing: { tone: 'warning', label: t.consentStatusMissing },
  }
  const { tone, label } = map[status] ?? map.missing
  return (
    <Badge tone={tone}>
      {status === 'granted' ? (
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {label}
    </Badge>
  )
}

function sourceLabel(
  t: ReturnType<typeof useLang>['t'],
  source: GuardianConsent['source'],
): string {
  return source === 'invite'
    ? t.consentSourceInvite
    : source === 'parent_account'
      ? t.consentSourceParentAccount
      : t.consentSourceStaffRecorded
}

export interface ConsentFieldValues {
  guardianName: string
  guardianPhone: string
  relationship: string
  accepted: boolean
  whatsappOptIn: boolean
}

/**
 * The guardian fields for a grant form. Controlled by the parent
 * form (InviteRegister validates with zod; staff/parent cards keep
 * local state). `showName=false` for the parent account, where the
 * guardian name is the account name.
 */
export function ConsentFields({
  values,
  onChange,
  showName = true,
  showPhone = true,
  errors = {},
  acceptLabel,
}: {
  values: ConsentFieldValues
  onChange: (next: ConsentFieldValues) => void
  showName?: boolean
  /** Invite form asks the guardian phone once as parent phone. */
  showPhone?: boolean
  /** Staff recording uses the attestation wording instead. */
  acceptLabel?: string
  errors?: Partial<Record<keyof ConsentFieldValues, string>>
}) {
  const { t } = useLang()
  const set = (patch: Partial<ConsentFieldValues>) =>
    onChange({ ...values, ...patch })
  return (
    <div className="space-y-4">
      {showName && (
        <Field
          label={t.consentGuardianName}
          required
          error={errors.guardianName}
        >
          <Input
            autoComplete="name"
            maxLength={120}
            value={values.guardianName}
            onChange={(e) => set({ guardianName: e.target.value })}
          />
        </Field>
      )}
      {showPhone && (
      <Field
        label={t.consentGuardianPhone}
        required
        hint={t.invitePhoneHint}
        error={errors.guardianPhone}
      >
        <Input
          inputMode="tel"
          autoComplete="tel"
          placeholder="01xxxxxxxxx"
          dir="ltr"
          className="ltr text-left"
          value={values.guardianPhone}
          onChange={(e) => set({ guardianPhone: e.target.value })}
        />
      </Field>
      )}
      <Field label={t.consentRelationship}>
        <Input
          maxLength={60}
          placeholder={t.consentRelationshipPlaceholder}
          value={values.relationship}
          onChange={(e) => set({ relationship: e.target.value })}
        />
      </Field>
      <div>
        <label className="flex min-h-12 cursor-pointer items-start gap-3 text-sm font-semibold leading-6 text-text">
          <input
            type="checkbox"
            className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--color-accent)]"
            checked={values.accepted}
            onChange={(e) => set({ accepted: e.target.checked })}
          />
          {acceptLabel ?? t.consentAcceptLabel}
        </label>
        {errors.accepted && (
          <p role="alert" className="mt-1 text-sm font-medium text-danger">
            {errors.accepted}
          </p>
        )}
      </div>
      <label className="flex min-h-12 cursor-pointer items-start gap-3 text-sm leading-6 text-text">
        <input
          type="checkbox"
          className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--color-accent)]"
          checked={values.whatsappOptIn}
          onChange={(e) => set({ whatsappOptIn: e.target.checked })}
        />
        {t.consentWhatsappLabel}
      </label>
    </div>
  )
}

const EMPTY: ConsentFieldValues = {
  guardianName: '',
  guardianPhone: '',
  relationship: '',
  accepted: false,
  whatsappOptIn: false,
}

function validEgyptianPhone(raw: string): boolean {
  const digits = raw.replace(/[\s-]/g, '')
  const local = digits.startsWith('+20')
    ? `0${digits.slice(3)}`
    : digits.startsWith('0020')
      ? `0${digits.slice(4)}`
      : digits
  return /^01[0125]\d{8}$/.test(local)
}

// --- parent account ----------------------------------------------------------

function ParentChildConsent({
  orgId,
  child,
  consent,
}: {
  orgId: string
  child: ChildConsent
  consent: ConsentText
}) {
  const { t, lang } = useLang()
  const grant = useGrantConsent(orgId)
  const withdraw = useWithdrawConsent(orgId)
  const [values, setValues] = useState<ConsentFieldValues>(EMPTY)
  const [errors, setErrors] = useState<
    Partial<Record<keyof ConsentFieldValues, string>>
  >({})
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false)
  const needsGrant = child.status !== 'granted'
  const busy = grant.isPending || withdraw.isPending

  const submitGrant = () => {
    const next: typeof errors = {}
    if (!validEgyptianPhone(values.guardianPhone)) {
      next.guardianPhone = t.consentGuardianPhoneRequired
    }
    if (!values.accepted) next.accepted = t.consentAcceptRequired
    setErrors(next)
    if (Object.keys(next).length) return
    grant.mutate(
      {
        student_id: child.student_id,
        guardian_phone: values.guardianPhone.trim(),
        relationship: values.relationship.trim() || null,
        consent_version: consent.version,
        consent_accepted: true,
        whatsapp_opt_in: values.whatsappOptIn,
      },
      {
        onSuccess: () => {
          setValues(EMPTY)
          toast.success(t.consentGrantedToast)
        },
        onError: (err) =>
          toast.error(
            err instanceof ApiError && err.code === 'consent_version_stale'
              ? t.consentStaleError
              : t.unknownError,
          ),
      },
    )
  }

  return (
    <div className="rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-text">{child.student_name}</p>
        <ConsentStatusBadge status={child.status} />
      </div>
      {child.consent && (
        <p className="mt-1.5 text-sm leading-6 text-muted">
          {fmt(t.consentByGuardian, { name: child.consent.guardian_name })}
          {' · '}
          {sourceLabel(t, child.consent.source)}
          {' · '}
          {fmt(t.consentGrantedOn, {
            date: formatDate(child.consent.granted_at, lang),
          })}
        </p>
      )}
      {needsGrant && (
        <div className="mt-4 space-y-4">
          <ConsentTextBlock consent={consent} />
          <ConsentFields
            values={values}
            onChange={setValues}
            showName={false}
            errors={errors}
          />
          <Button
            type="button"
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={submitGrant}
          >
            {grant.isPending ? t.saving : t.consentGrantBtn}
          </Button>
        </div>
      )}
      {child.consent && child.status !== 'withdrawn' && (
        <>
          <Button
            type="button"
            variant="secondary"
            className="mt-3"
            disabled={busy}
            onClick={() => setConfirmingWithdraw(true)}
          >
            {t.consentWithdrawBtn}
          </Button>
          <ConfirmDialog
            open={confirmingWithdraw}
            onOpenChange={setConfirmingWithdraw}
            title={t.consentWithdrawConfirmTitle}
            description={t.consentWithdrawConfirmBody}
            confirmLabel={t.consentWithdrawBtn}
            destructive
            busy={withdraw.isPending}
            onConfirm={async () => {
              await withdraw.mutateAsync(child.consent!.id)
              setConfirmingWithdraw(false)
              toast.success(t.consentWithdrawnToast)
            }}
          />
        </>
      )}
    </div>
  )
}

export function ParentConsentCard({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const consentsQ = useParentConsents(orgId)

  if (consentsQ.isPending) {
    return (
      <Card className="p-5">
        <Spinner />
      </Card>
    )
  }
  if (consentsQ.isError) {
    return (
      <Card className="p-5">
        <h2 className="font-bold text-text">{t.consentTitle}</h2>
        <p role="alert" className="mt-2 text-sm leading-6 text-danger">
          {t.consentLoadError}
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          onClick={() => void consentsQ.refetch()}
        >
          {t.retry}
        </Button>
      </Card>
    )
  }
  if (!consentsQ.data.children?.length) return null

  return (
    <Card className="p-5">
      <h2 className="font-bold text-text">{t.consentTitle}</h2>
      <p className="mt-1 text-sm leading-6 text-muted">
        {t.consentSubtitle}
      </p>
      <div className="mt-4 space-y-3">
        {consentsQ.data.children.map((child) => (
          <ParentChildConsent
            key={child.student_id}
            orgId={orgId}
            child={child}
            consent={consentsQ.data.consent}
          />
        ))}
      </div>
    </Card>
  )
}

// --- staff (student file) ------------------------------------------------------

export function StudentConsentSection({
  orgId,
  studentId,
  canWithdraw,
}: {
  orgId: string
  studentId: string
  /** Owner/admin only (backend enforces too). */
  canWithdraw: boolean
}) {
  const { t, lang } = useLang()
  const consentsQ = useStudentConsents(orgId, studentId)
  const record = useRecordStudentConsent(orgId, studentId)
  const staffWithdraw = useStaffWithdrawConsent(orgId, studentId)
  const [recording, setRecording] = useState(false)
  const [values, setValues] = useState<ConsentFieldValues>(EMPTY)
  const [errors, setErrors] = useState<
    Partial<Record<keyof ConsentFieldValues, string>>
  >({})
  const [confirmingWithdraw, setConfirmingWithdraw] =
    useState<GuardianConsent | null>(null)

  if (consentsQ.isPending) return <Spinner />
  if (consentsQ.isError) {
    // Assistants/parents get 403 here by design — the section is
    // simply absent for them, never an error wall in the file.
    if (consentsQ.error instanceof ApiError && consentsQ.error.status === 403) {
      return null
    }
    return (
      <div>
        <p role="alert" className="text-sm leading-6 text-danger">
          {t.consentLoadError}
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-2"
          onClick={() => void consentsQ.refetch()}
        >
          {t.retry}
        </Button>
      </div>
    )
  }

  const data = consentsQ.data
  const history = data.history ?? []
  const busy = record.isPending || staffWithdraw.isPending

  const submitRecord = () => {
    const next: typeof errors = {}
    if (values.guardianName.trim().length < 2) {
      next.guardianName = t.consentGuardianNameRequired
    }
    if (!validEgyptianPhone(values.guardianPhone)) {
      next.guardianPhone = t.consentGuardianPhoneRequired
    }
    if (!values.accepted) next.accepted = t.consentStaffAttestRequired
    setErrors(next)
    if (Object.keys(next).length) return
    record.mutate(
      {
        guardian_name: values.guardianName.trim(),
        guardian_phone: values.guardianPhone.trim(),
        relationship: values.relationship.trim() || null,
        consent_version: data.consent.version,
        attested: true,
        whatsapp_opt_in: values.whatsappOptIn,
      },
      {
        onSuccess: () => {
          setValues(EMPTY)
          setRecording(false)
          toast.success(t.consentRecordedToast)
        },
        onError: (err) =>
          toast.error(
            err instanceof ApiError && err.code === 'consent_version_stale'
              ? t.consentStaleError
              : t.unknownError,
          ),
      },
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-text">{t.consentTitle}</h3>
        <ConsentStatusBadge status={data.status} />
      </div>

      {history.length === 0 ? (
        <p className="mt-2 text-sm leading-6 text-muted">
          {t.consentNoHistory}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {history.map((row) => (
            <li
              key={row.id}
              className="rounded-xl border border-border p-3 text-sm leading-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-text">
                  {row.guardian_name}
                  {row.relationship ? ` (${row.relationship})` : ''}
                </span>
                <ConsentStatusBadge status={row.status} />
              </div>
              <p className="mt-1 text-muted">
                <span dir="ltr" className="ltr">
                  {row.guardian_phone}
                </span>
                {' · '}
                {sourceLabel(t, row.source)}
                {' · '}
                {fmt(t.consentGrantedOn, {
                  date: formatDate(row.granted_at, lang),
                })}
                {' · '}
                <span dir="ltr">{row.consent_version}</span>
              </p>
              {canWithdraw && row.status !== 'withdrawn' && (
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-2"
                  disabled={busy}
                  onClick={() => setConfirmingWithdraw(row)}
                >
                  {t.consentWithdrawBtn}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!recording ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          onClick={() => setRecording(true)}
        >
          {t.consentStaffRecordBtn}
        </Button>
      ) : (
        <div className="mt-4 space-y-4">
          <ConsentTextBlock consent={data.consent} />
          <ConsentFields
            values={values}
            onChange={setValues}
            errors={errors}
            acceptLabel={t.consentStaffAttestLabel}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={submitRecord}
            >
              {record.isPending ? t.saving : t.consentStaffRecordBtn}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setRecording(false)}
            >
              {t.cancel}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmingWithdraw}
        onOpenChange={(open) => {
          if (!open) setConfirmingWithdraw(null)
        }}
        title={t.consentWithdrawConfirmTitle}
        description={t.consentWithdrawConfirmBody}
        confirmLabel={t.consentWithdrawBtn}
        destructive
        busy={staffWithdraw.isPending}
        onConfirm={async () => {
          if (!confirmingWithdraw) return
          await staffWithdraw.mutateAsync(confirmingWithdraw.id)
          setConfirmingWithdraw(null)
          toast.success(t.consentWithdrawnToast)
        }}
      />
    </div>
  )
}
