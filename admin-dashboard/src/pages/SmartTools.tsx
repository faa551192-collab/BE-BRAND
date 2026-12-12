/**
 * Smart tools page (Phase 23B, §23 items 5/6/9).
 *
 * - Import students from phone contacts: Contact Picker where the
 *   browser supports it, CSV/vCard file fallback where it does not.
 *   Always preview-before-import (server validates + dedupes).
 * - Scheduled messages: write now, surfaced at the set time as an
 *   in-app notification + ready wa.me link. HONEST: nothing is
 *   auto-sent on WhatsApp (no WhatsApp Business yet) — the teacher
 *   taps the link and sends manually, then marks it sent.
 * - One-tap full org Excel export (OWNER/ADMIN only, server-enforced).
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'
import {
  contactPickerAvailable,
  createScheduledMessage,
  downloadOrgExport,
  importContacts,
  listScheduledMessages,
  parseContactsFile,
  pickPhoneContacts,
  previewContacts,
  scheduledMessageAction,
  type ContactPreviewRow,
  type ContactRow,
  type ScheduledMessage,
} from '../lib/phase23b'
import type { Group, Page } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from '../components/ui'

export default function SmartTools() {
  const { org, isOwner } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId

  const [groups, setGroups] = useState<Group[]>([])
  // Contacts import state
  const [grade, setGrade] = useState('prep1')
  const [groupId, setGroupId] = useState('')
  const [pendingRows, setPendingRows] = useState<ContactRow[]>([])
  const [preview, setPreview] = useState<ContactPreviewRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  // Scheduled messages state
  const [messages, setMessages] = useState<ScheduledMessage[]>([])
  const [msgTitle, setMsgTitle] = useState('')
  const [msgBody, setMsgBody] = useState('')
  const [msgWhen, setMsgWhen] = useState('')
  const [msgPhone, setMsgPhone] = useState('')
  const [msgGroupId, setMsgGroupId] = useState('')

  const loadMessages = useCallback(async () => {
    if (!orgId) return
    try {
      setMessages(await listScheduledMessages(orgId))
    } catch {
      // Non-critical: the list just stays as-is.
    }
  }, [orgId])

  useEffect(() => {
    if (!orgId) return
    void (async () => {
      try {
        const data = await api<Page<Group>>(
          `/groups${qs({ organization_id: orgId, per_page: 100 })}`,
        )
        setGroups(data.items)
      } catch {
        setGroups([])
      }
      await loadMessages()
    })()
  }, [orgId, loadMessages])

  const runPreview = async (rows: ContactRow[]) => {
    if (!orgId || rows.length === 0) return
    setBusy(true)
    try {
      const result = await previewContacts(orgId, rows, grade)
      setPendingRows(rows)
      setPreview(result.rows)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const onPickContacts = async () => {
    try {
      const rows = await pickPhoneContacts()
      await runPreview(rows)
    } catch {
      toast.error(t.smartContactsPickerFailed)
    }
  }

  const onFile = async (file: File | null) => {
    if (!file || busy) return
    try {
      const text = await file.text()
      await runPreview(parseContactsFile(file.name, text))
    } catch {
      toast.error(t.smartContactsPickerFailed)
    }
  }

  const onImport = async () => {
    if (!orgId || busy) return
    setBusy(true)
    try {
      const result = await importContacts(
        orgId,
        pendingRows,
        grade,
        groupId || null,
      )
      toast.success(fmt(t.smartContactsImported, { count: result.created }))
      setPreview(null)
      setPendingRows([])
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const onSchedule = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !msgWhen || busy) return
    setBusy(true)
    try {
      await createScheduledMessage(orgId, {
        title: msgTitle,
        body: msgBody,
        // datetime-local is the teacher's wall clock; send as ISO
        // with the browser's offset so the instant is exact.
        send_at: new Date(msgWhen).toISOString(),
        group_id: msgGroupId || null,
        student_id: null,
        recipient_phone: msgPhone || null,
      })
      toast.success(t.smartScheduledCreated)
      setMsgTitle('')
      setMsgBody('')
      setMsgWhen('')
      setMsgPhone('')
      await loadMessages()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const onMessageAction = async (
    id: string,
    action: 'cancel' | 'mark-sent',
  ) => {
    if (!orgId || busy) return
    setBusy(true)
    try {
      await scheduledMessageAction(orgId, id, action)
      await loadMessages()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const statusLabel = (status: ScheduledMessage['status']) =>
    status === 'scheduled'
      ? t.smartMsgScheduled
      : status === 'due'
        ? t.smartMsgDue
        : status === 'sent'
          ? t.smartMsgSent
          : t.smartMsgCancelled

  if (!orgId) return <EmptyState message={t.noOrganization} />

  return (
    <div className="space-y-6">
      <PageHeader title={t.smartTools} subtitle={t.smartToolsSubtitle} />

      {/* §23.5 contacts import */}
      <Card className="p-5">
        <h2 className="font-bold text-text">{t.smartContactsTitle}</h2>
        <p className="mt-1 text-sm text-muted">{t.smartContactsHint}</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t.smartContactsGrade}>
            <Select value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="prep1">{t.gradePrep1}</option>
              <option value="prep2">{t.gradePrep2}</option>
              <option value="prep3">{t.gradePrep3}</option>
            </Select>
          </Field>
          <Field label={t.smartContactsGroup}>
            <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">{t.smartContactsNoGroup}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {contactPickerAvailable() ? (
            <Button onClick={() => void onPickContacts()} disabled={busy}>
              {t.smartContactsPick}
            </Button>
          ) : (
            <p className="text-sm text-muted">{t.smartContactsPickerUnavailable}</p>
          )}
          <label className="inline-flex min-h-12 cursor-pointer items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold text-text hover:bg-surface-muted">
            {t.smartContactsFile}
            <input
              type="file"
              accept=".csv,.vcf,text/csv,text/vcard"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {busy && <Spinner />}
        </div>

        {preview && (
          <div className="mt-4">
            <p className="text-sm font-medium text-text">
              {fmt(t.smartContactsPreviewSummary, {
                ready: preview.filter((r) => r.status === 'ready').length,
                duplicate: preview.filter((r) => r.status === 'duplicate').length,
                invalid: preview.filter((r) => r.status === 'invalid').length,
              })}
            </p>
            <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <tbody>
                  {preview.map((row) => (
                    <tr key={row.index} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 font-medium text-text">{row.full_name}</td>
                      <td className="px-3 py-2 text-muted" dir="ltr">
                        {row.phone ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        {row.status === 'ready'
                          ? t.smartContactsReady
                          : row.status === 'duplicate'
                            ? t.smartContactsDuplicate
                            : t.smartContactsInvalid}
                        {row.reasons.length > 0 && (
                          <span className="block text-xs text-muted">
                            {row.reasons.join(' ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex gap-2">
              <Button onClick={() => void onImport()} disabled={busy}>
                {t.smartContactsImportBtn}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setPreview(null)}
                disabled={busy}
              >
                {t.cancel}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* §23.6 scheduled messages */}
      <Card className="p-5">
        <h2 className="font-bold text-text">{t.smartScheduledTitle}</h2>
        <p className="mt-1 text-sm text-muted">{t.smartScheduledHint}</p>
        <form
          onSubmit={onSchedule}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <Field label={t.smartMsgTitleLabel}>
            <Input value={msgTitle} onChange={(e) => setMsgTitle(e.target.value)} required />
          </Field>
          <Field label={t.smartMsgWhen}>
            <Input
              type="datetime-local"
              value={msgWhen}
              onChange={(e) => setMsgWhen(e.target.value)}
              required
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <Field label={t.smartMsgPhone}>
            <Input
              type="tel"
              inputMode="tel"
              value={msgPhone}
              onChange={(e) => setMsgPhone(e.target.value)}
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <Field label={t.smartMsgGroup}>
            <Select value={msgGroupId} onChange={(e) => setMsgGroupId(e.target.value)}>
              <option value="">{t.smartContactsNoGroup}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t.smartMsgBodyLabel}>
              <Textarea
                value={msgBody}
                onChange={(e) => setMsgBody(e.target.value)}
                required
                rows={3}
              />
            </Field>
          </div>
          <div>
            <Button type="submit" disabled={busy}>
              {t.smartScheduleBtn}
            </Button>
          </div>
        </form>

        <div className="mt-5 space-y-3">
          {messages.length === 0 ? (
            <EmptyState message={t.smartNoMessages} />
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-text">{m.title}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{m.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {formatDateTime(m.send_at, lang)} · {statusLabel(m.status)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {m.wa_link && m.status !== 'sent' && m.status !== 'cancelled' && (
                      <a
                        href={m.wa_link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-12 items-center rounded-xl bg-green-600 px-3 py-2 text-sm font-semibold text-white hover:bg-green-700"
                      >
                        {t.smartSendWhatsapp}
                      </a>
                    )}
                    {(m.status === 'due' || m.status === 'scheduled') && (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => void onMessageAction(m.id, 'mark-sent')}
                        >
                          {t.smartMarkSent}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => void onMessageAction(m.id, 'cancel')}
                        >
                          {t.cancel}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* §23.9 org export */}
      <Card className="p-5">
        <h2 className="font-bold text-text">{t.smartExportTitle}</h2>
        <p className="mt-1 text-sm text-muted">{t.smartExportHint}</p>
        {isOwner ? (
          <Button
            className="mt-4"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await downloadOrgExport(orgId)
                toast.success(t.smartExportDone)
              } catch (err) {
                toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
              } finally {
                setBusy(false)
              }
            }}
          >
            {t.smartExportBtn}
          </Button>
        ) : (
          <p className="mt-3 text-sm text-muted">{t.smartExportOwnerOnly}</p>
        )}
      </Card>
    </div>
  )
}
