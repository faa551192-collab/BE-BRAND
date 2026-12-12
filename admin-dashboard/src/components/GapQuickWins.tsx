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
import { useCallback, useEffect, useState } from 'react'
import { Megaphone, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import type { Guardian, Member, Page } from '../lib/types'
import { Button, Card, Field, Input, Select } from './ui'
import { ConfirmDialog } from './ConfirmDialog'

interface StudentLink {
  student_id: string
  user_id: string
  user_email: string | null
  user_full_name: string | null
}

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
  const [guardians, setGuardians] = useState<Guardian[]>([])
  const [link, setLink] = useState<StudentLink | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [parentPick, setParentPick] = useState('')
  const [studentPick, setStudentPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [unlinkGuardian, setUnlinkGuardian] = useState<Guardian | null>(null)
  const [unlinkStudent, setUnlinkStudent] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await api<Guardian[]>(
        `/students/${studentId}/guardians${qs({ organization_id: orgId })}`,
      )
      setGuardians(Array.isArray(data) ? data : [])
    } catch {
      setGuardians([])
    }
    try {
      setLink(
        await api<StudentLink>(
          `/students/${studentId}/student-link${qs({ organization_id: orgId })}`,
        ),
      )
    } catch {
      // 404 = no link yet (the normal case before linking).
      setLink(null)
    }
    try {
      const data = await api<Page<Member>>(
        `/organizations/${orgId}/members${qs({ page: 1, per_page: 100 })}`,
      )
      setMembers(data.items ?? [])
    } catch {
      setMembers([])
    }
  }, [orgId, studentId])

  useEffect(() => {
    void load()
  }, [load])

  const parents = members.filter(
    (m) =>
      m.role === 'PARENT' &&
      !guardians.some((g) => g.parent_user_id === m.user_id),
  )
  const studentAccounts = members.filter((m) => m.role === 'STUDENT')

  const run = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(okMsg)
      await load()
    } catch (err) {
      toast.error(errText(t, err))
    } finally {
      setBusy(false)
    }
  }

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
                await api(
                  `/students/${studentId}/guardians${qs({ organization_id: orgId })}`,
                  { method: 'POST', body: { parent_user_id: parentPick } },
                )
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
          <span>{link.user_full_name ?? link.user_email ?? link.user_id}</span>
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
                    await api(
                      `/students/${studentId}/student-link${qs({ organization_id: orgId })}`,
                      { method: 'POST', body: { user_id: studentPick } },
                    )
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
            await api(
              `/students/${studentId}/guardians/${unlinkGuardian.parent_user_id}${qs({ organization_id: orgId })}`,
              { method: 'DELETE' },
            )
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
            await api(
              `/students/${studentId}/student-link/${link.user_id}${qs({ organization_id: orgId })}`,
              { method: 'DELETE' },
            )
          }, t.studentAccountUnlinked)
          setUnlinkStudent(false)
        }}
      />
    </div>
  )
}

interface Announcement {
  id: string
  title: string
  body: string
  is_active: boolean
}

const DISMISSED_KEY = 'be-brand-dismissed-announcements'

/** Platform announcements banner (GET /announcements/active) — shown
 * to every signed-in org user in Layout; dismissal is per-browser. */
export function AnnouncementsBanner() {
  const { t } = useLang()
  const [items, setItems] = useState<Announcement[]>([])
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]
    } catch {
      return []
    }
  })

  useEffect(() => {
    let cancelled = false
    api<Announcement[]>('/announcements/active')
      .then((data) => {
        if (!cancelled) setItems((Array.isArray(data) ? data : []).filter((a) => a.is_active))
      })
      .catch(() => {
        // Non-critical: no banner when the fetch fails.
      })
    return () => {
      cancelled = true
    }
  }, [])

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
  const [optedIn, setOptedIn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<{ opted_in: boolean }>(
      `/me/notification-preferences${qs({ organization_id: orgId, channel: 'whatsapp' })}`,
    )
      .then((data) => {
        if (!cancelled) setOptedIn(data.opted_in)
      })
      .catch(() => {
        if (!cancelled) setOptedIn(false)
      })
    return () => {
      cancelled = true
    }
  }, [orgId])

  const toggle = async (next: boolean) => {
    setBusy(true)
    try {
      const data = await api<{ opted_in: boolean }>(
        '/me/notification-preferences',
        {
          method: 'PUT',
          body: { organization_id: orgId, channel: 'whatsapp', opted_in: next },
        },
      )
      setOptedIn(data.opted_in)
      toast.success(t.notifPrefsSaved)
    } catch (err) {
      toast.error(errText(t, err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-bold text-text">{t.notifPrefsTitle}</h2>
      <p className="mb-3 text-sm text-muted">{t.notifPrefsHint}</p>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-semibold text-text">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0 accent-[var(--accent,#c00)]"
          checked={optedIn ?? false}
          disabled={busy || optedIn === null}
          onChange={(e) => void toggle(e.target.checked)}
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
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<'grant' | 'revoke' | null>(null)

  const orgName =
    organizations.find((o) => o.organization_id === orgId)?.name ?? ''

  const loadStatus = useCallback(
    async (id: string) => {
      if (!id) {
        setStatus(null)
        return
      }
      try {
        const data = await api<{
          support_active: boolean
          ends_at: string | null
        }>(`/auth/support/status${qs({ organization_id: id })}`)
        setStatus(
          data.support_active
            ? fmt(t.supportStatusActive, {
                time: data.ends_at ? formatDate(data.ends_at, lang) : '',
              })
            : t.supportStatusInactive,
        )
      } catch (err) {
        setStatus(errText(t, err))
      }
    },
    [t, lang],
  )

  const run = async (kind: 'grant' | 'revoke') => {
    setBusy(true)
    try {
      if (kind === 'grant') {
        await api('/auth/support/grant', {
          method: 'POST',
          body: {
            organization_id: orgId,
            duration_minutes: Math.min(480, Math.max(1, Number(minutes) || 60)),
            reason: reason.trim(),
          },
        })
        toast.success(t.supportGranted)
      } else {
        await api('/auth/support/revoke', {
          method: 'POST',
          body: { organization_id: orgId, reason: reason.trim() || null },
        })
        toast.success(t.supportRevoked)
      }
      await loadStatus(orgId)
      onChanged?.()
    } catch (err) {
      toast.error(errText(t, err))
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }

  return (
    <div className="mt-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={t.supportOrgLabel}>
          <Select
            value={orgId}
            onChange={(e) => {
              setOrgId(e.target.value)
              void loadStatus(e.target.value)
            }}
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
