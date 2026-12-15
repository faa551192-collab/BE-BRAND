/**
 * Gap wave FINAL — promised-but-missing UI quick wins (decision audit
 * §1.2–1.6 + §5 support grant/revoke). Every control here calls a real
 * backend endpoint that previously had NO UI caller:
 *  - StudentLinksPanel: POST/DELETE /students/{id}/guardians[/{parent}]
 *    and POST/GET/DELETE /students/{id}/student-link[/{user}]
 *  - AnnouncementsBanner: GET /announcements/active (org-facing)
 *  - NotificationPreferencesCard: GET/PUT /me/notification-preferences
 *  - SupportGrantPanel: POST /auth/support/grant|revoke,
 *    GET /auth/support/status (super-admin only, Platform page)
 * Attendance correction (PATCH /attendance/{id}) lives in
 * pages/Attendance.tsx next to the records table it edits.
 * All buttons/selects are >=48px (ui Button/Input/Select min-h-12);
 * destructive unlinks/revokes go through ConfirmDialog.
 */
import { useState } from 'react'
import { Megaphone, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  useActiveAnnouncements,
  useLinkGuardian,
  useLinkStudentAccount,
  useNotificationPreferences,
  useOrgMembersList,
  useStudentAccountLink,
  useStudentGuardians,
  useSupportGrant,
  useSupportRevoke,
  useSupportStatus,
  useUnlinkGuardian,
  useUnlinkStudentAccount,
  useUpdateNotificationPreferences,
} from '../lib/queries-student'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import type { Guardian } from '../lib/types'
import { Button, Card, Field, Input, Select } from './ui'
import { ConfirmDialog } from './ConfirmDialog'

function errText(t: Parameters<typeof apiErrorLabel>[0], err: unknown): string {
  return err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
}

/** Guardian linking + student-account linking for one student.
 * Account choices come from the org members list (PARENT / STUDENT
 * roles); accounts themselves are created on the Organizations page. */
export function StudentLinksPanel({
  orgId,
  studentId,
}: {
  orgId: string
  studentId: string
}) {
  const { t } = useLang()
  const guardiansQ = useStudentGuardians(orgId, studentId)
  const linkQ = useStudentAccountLink(orgId, studentId)
  const membersQ = useOrgMembersList(orgId)
  const guardians = guardiansQ.data ?? []
  const link = linkQ.data ?? null
  const members = membersQ.data ?? []
  const [parentPick, setParentPick] = useState('')
  const [studentPick, setStudentPick] = useState('')
  const [unlinkGuardian, setUnlinkGuardian] = useState<Guardian | null>(null)
  const [unlinkStudent, setUnlinkStudent] = useState(false)
  const linkGuardianM = useLinkGuardian(orgId, studentId)
  const unlinkGuardianM = useUnlinkGuardian(orgId, studentId)
  const linkStudentM = useLinkStudentAccount(orgId, studentId)
  const unlinkStudentM = useUnlinkStudentAccount(orgId, studentId)
  const busy =
    linkGuardianM.isPending ||
    unlinkGuardianM.isPending ||
    linkStudentM.isPending ||
    unlinkStudentM.isPending

  const parents = members.filter(
    (m) =>
      m.role === 'PARENT' &&
      !guardians.some((g) => g.parent_user_id === m.user_id),
  )
  const studentAccounts = members.filter((m) => m.role === 'STUDENT')

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn()
      toast.success(okMsg)
    } catch (err) {
      toast.error(errText(t, err))
    }
  }

  if (membersQ.isError || guardiansQ.isError) return <p role="alert" className="text-sm text-danger-text">{t.unknownError}</p>
  return (
    <div>
      <h3 className="mb-2 font-semibold text-text">{t.guardiansTitle}</h3>
      {guardians.length > 0 ? (
        <ul className="space-y-2">
          {guardians.map((g) => (
            <li
              key={g.parent_user_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-1 text-sm text-muted"
            >
              <span>{g.parent_full_name ?? g.parent_email ?? '—'}</span>
              <Button
                type="button"
                variant="ghost"
                className="min-h-12 text-danger"
                disabled={busy}
                onClick={() => setUnlinkGuardian(g)}
              >
                {t.unlinkBtn}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-faint">{t.noGuardianYet}</p>
      )}
      {parents.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <Field label={t.pickParentAccount}>
              <Select
                value={parentPick}
                onChange={(e) => setParentPick(e.target.value)}
              >
                <option value="">{t.pickParentAccount}</option>
                {parents.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.full_name} ({m.email})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button
            type="button"
            disabled={busy || !parentPick}
            onClick={() =>
              void run(async () => {
                await linkGuardianM.mutateAsync(parentPick)
                setParentPick('')
              }, t.guardianLinked)
            }
          >
            {t.linkGuardianBtn}
          </Button>
        </div>
      ) : (
        guardians.length === 0 && (
          <p className="mt-2 text-xs text-faint">{t.noParentAccounts}</p>
        )
      )}

      <h3 className="mb-2 mt-6 font-semibold text-text">
        {t.studentAccountTitle}
      </h3>
      {link ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-1 text-sm text-muted">
          <span>{link.user_full_name ?? link.user_email ?? '—'}</span>
          <Button
            type="button"
            variant="ghost"
            className="min-h-12 text-danger"
            disabled={busy}
            onClick={() => setUnlinkStudent(true)}
          >
            {t.unlinkBtn}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-faint">{t.noStudentAccountYet}</p>
          {studentAccounts.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="min-w-52 flex-1">
                <Field label={t.pickStudentAccount}>
                  <Select
                    value={studentPick}
                    onChange={(e) => setStudentPick(e.target.value)}
                  >
                    <option value="">{t.pickStudentAccount}</option>
                    {studentAccounts.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.full_name} ({m.email})
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button
                type="button"
                disabled={busy || !studentPick}
                onClick={() =>
                  void run(async () => {
                    await linkStudentM.mutateAsync(studentPick)
                    setStudentPick('')
                  }, t.studentAccountLinked)
                }
              >
                {t.linkStudentAccountBtn}
              </Button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-faint">{t.noStudentAccounts}</p>
          )}
        </>
      )}

      <ConfirmDialog
        open={unlinkGuardian !== null}
        onOpenChange={(o) => !o && setUnlinkGuardian(null)}
        title={fmt(t.unlinkGuardianConfirm, {
          name:
            unlinkGuardian?.parent_full_name ??
            unlinkGuardian?.parent_email ??
            '',
        })}
        confirmLabel={t.unlinkBtn}
        destructive
        busy={busy}
        onConfirm={async () => {
          if (!unlinkGuardian) return
          await run(async () => {
            await unlinkGuardianM.mutateAsync(unlinkGuardian.parent_user_id)
          }, t.guardianUnlinked)
          setUnlinkGuardian(null)
        }}
      />
      <ConfirmDialog
        open={unlinkStudent}
        onOpenChange={setUnlinkStudent}
        title={fmt(t.unlinkStudentConfirm, {
          name: link?.user_full_name ?? link?.user_email ?? '',
        })}
        confirmLabel={t.unlinkBtn}
        destructive
        busy={busy}
        onConfirm={async () => {
          if (!link) return
          await run(async () => {
            await unlinkStudentM.mutateAsync(link.user_id)
          }, t.studentAccountUnlinked)
          setUnlinkStudent(false)
        }}
      />
    </div>
  )
}

const DISMISSED_KEY = 'be-brand-dismissed-announcements'

/** Platform announcements banner (GET /announcements/active) — shown
 * to every signed-in org user in Layout; dismissal is per-browser. */
export function AnnouncementsBanner() {
  const { t } = useLang()
  const announcementsQ = useActiveAnnouncements()
  const items = announcementsQ.data ?? []
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]
    } catch {
      return []
    }
  })

  const visible = items.filter((a) => !dismissed.includes(a.id))
  if (visible.length === 0) return null

  const dismiss = (id: string) => {
    const next = [...dismissed, id]
    setDismissed(next)
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    } catch {
      // Storage unavailable: dismissal lasts for this session only.
    }
  }

  return (
    <section aria-label={t.platformAnnouncements} className="mb-4 space-y-2">
      {visible.map((a) => (
        <div
          key={a.id}
          className="flex items-start gap-3 rounded-2xl border border-border bg-accent-soft px-4 py-3"
        >
          <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-accent-soft-text" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-text">{a.title}</p>
            <p className="whitespace-pre-wrap text-sm text-muted">{a.body}</p>
          </div>
          <button
            type="button"
            aria-label={t.dismissAnnouncement}
            onClick={() => dismiss(a.id)}
            className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      ))}
    </section>
  )
}

/** WhatsApp opt-in/opt-out for the signed-in user in their org
 * (GET/PUT /me/notification-preferences; default = opted OUT). */
export function NotificationPreferencesCard({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const prefsQ = useNotificationPreferences(orgId)
  const updatePrefsM = useUpdateNotificationPreferences(orgId)
  const optedIn = prefsQ.isPending ? null : (prefsQ.data ?? false)
  const busy = updatePrefsM.isPending

  const toggle = (next: boolean) => {
    updatePrefsM.mutate(next, {
      onSuccess: () => toast.success(t.notifPrefsSaved),
      onError: (err) => toast.error(errText(t, err)),
    })
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-bold text-text">{t.notifPrefsTitle}</h2>
      <p className="mb-3 text-sm text-muted">{t.notifPrefsHint}</p>
      <p className="mb-3 text-sm leading-6 text-muted">
        {t.notifPrefsStaffManaged}
      </p>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-semibold text-text">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0 accent-accent"
          checked={optedIn ?? false}
          disabled={busy || optedIn === null}
          onChange={(e) => toggle(e.target.checked)}
        />
        {t.whatsappOptIn}
      </label>
      <p className="text-sm text-muted" role="status">
        {optedIn === null
          ? t.loading
          : optedIn
            ? t.whatsappOptedIn
            : t.whatsappOptedOut}
      </p>
    </Card>
  )
}

/** Super-admin support-access grant/revoke/status for one org
 * (POST /auth/support/grant|revoke, GET /auth/support/status). */
export function SupportGrantPanel({
  organizations,
  onChanged,
}: {
  organizations: Array<{ organization_id: string; name: string }>
  onChanged?: () => void
}) {
  const { t, lang } = useLang()
  const [orgId, setOrgId] = useState('')
  const [minutes, setMinutes] = useState('60')
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState<'grant' | 'revoke' | null>(null)
  const statusQ = useSupportStatus(orgId)
  const grantM = useSupportGrant()
  const revokeM = useSupportRevoke()
  const busy = grantM.isPending || revokeM.isPending

  const orgName =
    organizations.find((o) => o.organization_id === orgId)?.name ?? ''

  const status = !orgId
    ? null
    : statusQ.isError
      ? errText(t, statusQ.error)
      : statusQ.data
        ? statusQ.data.support_active
          ? fmt(t.supportStatusActive, {
              time: statusQ.data.ends_at
                ? formatDate(statusQ.data.ends_at, lang)
                : '',
            })
          : t.supportStatusInactive
        : null

  const run = async (kind: 'grant' | 'revoke') => {
    try {
      if (kind === 'grant') {
        await grantM.mutateAsync({
          organization_id: orgId,
          duration_minutes: Math.min(480, Math.max(1, Number(minutes) || 60)),
          reason: reason.trim(),
        })
        toast.success(t.supportGranted)
      } else {
        await revokeM.mutateAsync({
          organization_id: orgId,
          reason: reason.trim() || null,
        })
        toast.success(t.supportRevoked)
      }
      onChanged?.()
    } catch (err) {
      toast.error(errText(t, err))
    } finally {
      setConfirming(null)
    }
  }

  return (
    <div className="mt-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={t.supportOrgLabel}>
          <Select
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
          >
            <option value="">{t.pickOrganizationPlaceholder}</option>
            {organizations.map((o) => (
              <option key={o.organization_id} value={o.organization_id}>
                {o.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.supportDurationMinutes}>
          <Input
            type="number"
            min={1}
            max={480}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </Field>
        <Field label={t.supportReason}>
          <Input
            value={reason}
            placeholder={t.supportReasonPlaceholder}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
      {status && (
        <p className="mt-2 text-sm text-muted" role="status">
          {status}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy || !orgId || !reason.trim()}
          onClick={() => setConfirming('grant')}
        >
          {t.supportGrantBtn}
        </Button>
        <Button
          type="button"
          variant="danger"
          disabled={busy || !orgId}
          onClick={() => setConfirming('revoke')}
        >
          {t.supportRevokeBtn}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={
          confirming === 'grant'
            ? fmt(t.supportGrantConfirm, { name: orgName, minutes })
            : fmt(t.supportRevokeConfirm, { name: orgName })
        }
        confirmLabel={
          confirming === 'grant' ? t.supportGrantBtn : t.supportRevokeBtn
        }
        destructive={confirming === 'revoke'}
        busy={busy}
        onConfirm={async () => {
          if (confirming) await run(confirming)
        }}
      />
    </div>
  )
}
