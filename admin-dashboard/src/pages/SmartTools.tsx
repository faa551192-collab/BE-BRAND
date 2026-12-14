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
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'
import {
  contactPickerAvailable,
  parseContactsFile,
  pickPhoneContacts,
  type ContactPreviewRow,
  type ContactRow,
  type ScheduledMessage,
} from '../lib/phase23b'
import {
  useCreateScheduledMessage,
  useDownloadOrgExport,
  useImportContacts,
  useOrgGroups,
  usePreviewContacts,
  useScheduledMessageAction,
  useScheduledMessages,
} from '../lib/queries-student'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  SkeletonRows,
  Spinner,
  Textarea,
  useClientPage,
} from '../components/ui'
import { DataTable } from '../components/DataTable'

export default function SmartTools() {
  const { org, isOwner } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId

  const groupsQ = useOrgGroups(orgId, { degrade: true })
  const groups = groupsQ.data ?? []
  const messagesQ = useScheduledMessages(orgId)
  const messages = messagesQ.data ?? []
  const messagesPager = useClientPage(messages)
  const previewM = usePreviewContacts(orgId)
  const importM = useImportContacts(orgId)
  const scheduleM = useCreateScheduledMessage(orgId)
  const messageActionM = useScheduledMessageAction(orgId)
  const exportM = useDownloadOrgExport(orgId)
  const busy =
    previewM.isPending ||
    importM.isPending ||
    scheduleM.isPending ||
    messageActionM.isPending ||
    exportM.isPending

  // Contacts import state
  const [grade, setGrade] = useState('prep1')
  const [groupId, setGroupId] = useState('')
  const [pendingRows, setPendingRows] = useState<ContactRow[]>([])
  const [preview, setPreview] = useState<ContactPreviewRow[] | null>(null)
  // Grade/group frozen at preview time: the preview was validated
  // for that grade, so the import must land exactly there even if
  // the selects change afterwards (they are also disabled while a
  // preview is open, so what the teacher sees is what imports).
  const [previewTarget, setPreviewTarget] = useState<{
    grade: string
    groupId: string
  } | null>(null)
  const readyCount = preview?.filter((r) => r.status === 'ready').length ?? 0

  // Scheduled-message form (RHF/Zod, errors in place).
  const msgSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.fieldRequired),
        when: z.string().min(1, t.fieldRequired),
        phone: z.string(),
        groupId: z.string(),
        body: z.string().trim().min(1, t.fieldRequired),
      }),
    [t],
  )
  const msgForm = useForm({
    resolver: zodResolver(msgSchema),
    defaultValues: { title: '', when: '', phone: '', groupId: '', body: '' },
  })

  const errToast = (err: unknown) =>
    toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)

  const runPreview = (rows: ContactRow[]) => {
    if (!orgId || rows.length === 0) return
    // Capture the target now — the closure values are the ones the
    // server validates against, whatever the selects do later.
    const target = { grade, groupId }
    previewM.mutate(
      { rows, grade: target.grade },
      {
        onSuccess: (result) => {
          setPendingRows(rows)
          setPreview(result.rows)
          setPreviewTarget(target)
        },
        onError: errToast,
      },
    )
  }

  const clearPreview = () => {
    setPreview(null)
    setPendingRows([])
    setPreviewTarget(null)
  }

  const onPickContacts = async () => {
    try {
      const rows = await pickPhoneContacts()
      runPreview(rows)
    } catch {
      toast.error(t.smartContactsPickerFailed)
    }
  }

  const onFile = async (file: File | null) => {
    if (!file || busy) return
    try {
      const text = await file.text()
      runPreview(parseContactsFile(file.name, text))
    } catch {
      toast.error(t.smartContactsPickerFailed)
    }
  }

  const onImport = () => {
    if (!orgId || busy || !previewTarget || readyCount === 0) return
    importM.mutate(
      {
        rows: pendingRows,
        grade: previewTarget.grade,
        groupId: previewTarget.groupId || null,
      },
      {
        onSuccess: (result) => {
          toast.success(fmt(t.smartContactsImported, { count: result.created }))
          clearPreview()
        },
        onError: errToast,
      },
    )
  }

  const onSchedule = msgForm.handleSubmit((values) => {
    if (!orgId || busy) return
    scheduleM.mutate(
      {
        title: values.title,
        body: values.body,
        // datetime-local is the teacher's wall clock; send as ISO
        // with the browser's offset so the instant is exact.
        send_at: new Date(values.when).toISOString(),
        group_id: values.groupId || null,
        student_id: null,
        recipient_phone: values.phone || null,
      },
      {
        onSuccess: () => {
          toast.success(t.smartScheduledCreated)
          msgForm.reset()
        },
        onError: errToast,
      },
    )
  })

  const onMessageAction = (id: string, action: 'cancel' | 'mark-sent') => {
    if (!orgId || busy) return
    messageActionM.mutate({ id, action }, { onError: errToast })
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
            <Select
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              disabled={preview !== null || previewM.isPending}
            >
              <option value="prep1">{t.gradePrep1}</option>
              <option value="prep2">{t.gradePrep2}</option>
              <option value="prep3">{t.gradePrep3}</option>
            </Select>
          </Field>
          <Field label={t.smartContactsGroup}>
            <Select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              disabled={preview !== null || previewM.isPending}
            >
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
          {/* sr-only (not hidden) keeps the input keyboard-focusable;
              the label shows the focus ring via has-[:focus-visible]. */}
          <label className="inline-flex min-h-12 cursor-pointer items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold text-text hover:bg-surface-muted has-[:focus-visible]:border-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
            {t.smartContactsFile}
            <input
              type="file"
              accept=".csv,.vcf,text/csv,text/vcard"
              className="sr-only"
              disabled={busy}
              onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {busy && <Spinner />}
        </div>

        {preview && (
          <div className="mt-4">
            <p className="text-sm font-medium text-text">
              {fmt(t.smartContactsPreviewSummary, {
                ready: readyCount,
                duplicate: preview.filter((r) => r.status === 'duplicate').length,
                invalid: preview.filter((r) => r.status === 'invalid').length,
              })}
            </p>
            {previewTarget && (
              <p className="mt-1 text-sm text-muted">
                {previewTarget.grade === 'prep2'
                  ? t.gradePrep2
                  : previewTarget.grade === 'prep3'
                    ? t.gradePrep3
                    : t.gradePrep1}
                {' · '}
                {groups.find((g) => g.id === previewTarget.groupId)?.name ??
                  t.smartContactsNoGroup}
              </p>
            )}
            <DataTable label={t.smartContactsTitle} minWidthClassName="min-w-[28rem]" maxHeightClassName="max-h-64" className="mt-2 rounded-xl border border-border">
                <tbody>
                  {preview.map((row) => (
                    <tr key={row.index} className="border-b border-border last:border-0">
                      <td className="break-words px-3 py-2 font-medium text-text">{row.full_name}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted" dir="ltr">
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
            </DataTable>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={onImport} disabled={busy || readyCount === 0}>
                {t.smartContactsImportBtn}
              </Button>
              <Button
                variant="secondary"
                onClick={clearPreview}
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
          noValidate
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <Field label={t.smartMsgTitleLabel} required error={msgForm.formState.errors.title?.message}>
            <Input {...msgForm.register('title')} />
          </Field>
          <Field label={t.smartMsgWhen} required error={msgForm.formState.errors.when?.message}>
            <Input
              type="datetime-local"
              dir="ltr"
              className="ltr text-left"
              {...msgForm.register('when')}
            />
          </Field>
          <Field label={t.smartMsgPhone}>
            <Input
              type="tel"
              inputMode="tel"
              dir="ltr"
              className="ltr text-left"
              {...msgForm.register('phone')}
            />
          </Field>
          <Field label={t.smartMsgGroup}>
            <Select {...msgForm.register('groupId')}>
              <option value="">{t.smartContactsNoGroup}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t.smartMsgBodyLabel} required error={msgForm.formState.errors.body?.message}>
              <Textarea rows={3} {...msgForm.register('body')} />
            </Field>
          </div>
          <div>
            <Button type="submit" disabled={busy}>
              {t.smartScheduleBtn}
            </Button>
          </div>
        </form>

        <div className="mt-5 space-y-3">
          {messagesQ.isPending ? (
            <SkeletonRows rows={2} />
          ) : messagesQ.isError ? (
            <ErrorBox message={t.unknownError} onRetry={() => void messagesQ.refetch()} />
          ) : messages.length === 0 ? (
            <EmptyState message={t.smartNoMessages} />
          ) : (
            messagesPager.pageItems.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-text">{m.title}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted [overflow-wrap:anywhere]">{m.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      <bdi>{formatDateTime(m.send_at, lang)}</bdi> · {statusLabel(m.status)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {m.wa_link && m.status !== 'sent' && m.status !== 'cancelled' && (
                      <a
                        href={m.wa_link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-12 items-center rounded-full bg-whatsapp px-3 py-2 text-sm font-semibold text-on-whatsapp hover:opacity-90"
                      >
                        {t.smartSendWhatsapp}
                      </a>
                    )}
                    {(m.status === 'due' || m.status === 'scheduled') && (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => onMessageAction(m.id, 'mark-sent')}
                        >
                          {t.smartMarkSent}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => onMessageAction(m.id, 'cancel')}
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
          {messagesPager.total > messagesPager.perPage && (
            <Pagination page={messagesPager.page} perPage={messagesPager.perPage} total={messagesPager.total} onPage={messagesPager.setPage} />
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
            onClick={() =>
              exportM.mutate(undefined, {
                onSuccess: () => toast.success(t.smartExportDone),
                onError: errToast,
              })
            }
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
