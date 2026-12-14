/**
 * Student file dialog (Phase 18) — the whole student in one place:
 * attendance/absence, exams/grades, fees, homework, teacher notes,
 * plus the per-student invite link and the parent WhatsApp button.
 * Every number comes from GET /teacher/students/{id}/file.
 *
 * NOTE (backend discrepancy, Dec 10): the file endpoint calls
 * list_fees internally, which 403s for TEACHER roles — so a plain
 * teacher opening a file gets a 403 from the backend until that is
 * fixed server-side. The dialog surfaces the backend error as-is.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  ArrowLeftRight,
  Check,
  Copy,
  Link2,
  MessageCircle,
  Pencil,
  Trash2,
  UserPlus,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, buttonVariants, Card, EmptyState, EnumLabel, ErrorBox, Field, Input, Select, Spinner, Textarea } from './ui'
import { ConfirmDialog } from './ConfirmDialog'
import { StudentLinksPanel } from './GapQuickWins'
import { StudentConsentSection } from './Consent'
import { apiErrorLabel, fmt, gradeLabel, useLang } from '../lib/i18n'
import { formatDate, formatMoney } from '../lib/format'
import { resolvePhotoUrl } from '../lib/phase20a'
import PhoneLink from './PhoneLink'
import { whatsappShareUrl, whatsappUrl } from '../lib/whatsapp'
import { useTransferGroups } from '../lib/queries-components'
import { transferStudent } from '../lib/phase19'
import {
  createInvite,
  createNote,
  deleteNote,
  getStudentFile,
  revokeInvite,
  updateNote,
  type StudentFile,
  type StudentInvite,
} from '../lib/teacherHub'

const STATUS_LABEL: Record<string, string> = {
  present: '✓',
  absent: '✗',
  late: '◷',
}

export default function StudentFileDialog({
  orgId,
  studentId,
  studentName,
  photoUrl,
  canWithdrawConsent = false,
  onClose,
}: {
  orgId: string
  studentId: string
  studentName: string | null
  /** Owner/admin may record a guardian withdrawal (backend
   *  enforces too); passed by callers so this dialog needs no
   *  AuthProvider of its own. */
  canWithdrawConsent?: boolean
  /** Phase 20A: the student's photo (relative endpoint) — shown in
   *  the file header when present. */
  photoUrl?: string | null
  onClose: () => void
}) {
  const { t, lang } = useLang()
  const [file, setFile] = useState<StudentFile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [noteText, setNoteText] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [inviteGroupId, setInviteGroupId] = useState('')
  const [invite, setInvite] = useState<StudentInvite | null>(null)
  const [busy, setBusy] = useState(false)
  const [noteToDelete, setNoteToDelete] = useState<string | null>(null)
  // Phase 19: transfer to another group — one tap, code stays the same.
  const [showTransfer, setShowTransfer] = useState(false)
  // Fetched when the transfer card opens; a failed load degrades
  // to an empty picker, as the old on-open fetch did.
  const transferGroupsQ = useTransferGroups(orgId, showTransfer)
  const allGroups = transferGroupsQ.isError
    ? []
    : (transferGroupsQ.data ?? [])
  const [targetGroupId, setTargetGroupId] = useState('')
  const [fromGroupId, setFromGroupId] = useState('')
  const [transferBusy, setTransferBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getStudentFile(orgId, studentId)
      setFile(data)
      if (data.groups.length > 0) setInviteGroupId(data.groups[0].id)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, studentId, t])

  useEffect(() => {
    void load()
  }, [load])

  const submitNote = async (e: FormEvent) => {
    e.preventDefault()
    if (!noteText.trim()) return
    setBusy(true)
    try {
      await createNote(orgId, studentId, noteText.trim())
      setNoteText('')
      toast.success(t.noteAdded)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const saveEditedNote = async (noteId: string) => {
    if (!editingText.trim()) return
    setBusy(true)
    try {
      await updateNote(orgId, noteId, editingText.trim())
      setEditingNoteId(null)
      toast.success(t.noteUpdated)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const removeNote = async (noteId: string) => {
    setBusy(true)
    try {
      await deleteNote(orgId, noteId)
      toast.success(t.noteDeleted)
      setNoteToDelete(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const makeInvite = async () => {
    if (!inviteGroupId) return
    setBusy(true)
    try {
      const created = await createInvite(orgId, inviteGroupId, studentId)
      setInvite(created)
      toast.success(t.inviteCreated)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const dropInvite = async () => {
    if (!invite) return
    setBusy(true)
    try {
      await revokeInvite(orgId, invite.id)
      setInvite(null)
      toast.success(t.inviteRevoked)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const openTransfer = () => {
    setShowTransfer(true)
    setTargetGroupId('')
    // Default the source when there is exactly one enrollment
    // (the backend accepts an omitted from_group_id then).
    if (file && file.groups.length === 1) setFromGroupId(file.groups[0].id)
  }

  const doTransfer = async () => {
    if (!targetGroupId || !student) return
    const target = allGroups.find((g) => g.id === targetGroupId)
    if (!target) return
    setTransferBusy(true)
    try {
      await transferStudent(
        orgId,
        studentId,
        targetGroupId,
        file && file.groups.length > 1 ? fromGroupId || undefined : undefined,
      )
      toast.success(fmt(t.transferDone, { name: student.full_name, group: target.name }))
      setShowTransfer(false)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setTransferBusy(false)
    }
  }

  const copyInviteLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t.linkCopied)
    } catch {
      // Clipboard unavailable (old browser / no permission): select
      // the text instead — the read-only input below is selectable.
      toast.error(t.unknownError)
    }
  }

  const student = file?.student
  const parentWa = student ? whatsappUrl(student.parent_phone) : null
  const inviteUrl = invite?.url ? new URL(invite.url, window.location.origin).toString() : null
  const inviteText = inviteUrl
    ? `${student?.full_name ?? studentName ?? ''} — ${t.inviteTitle}: ${inviteUrl}`
    : ''
  const inviteWa = inviteUrl
    ? parentWa
      ? whatsappUrl(student?.parent_phone, inviteText)
      : whatsappShareUrl(inviteText)
    : null

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {t.studentFileTitle} — {student?.full_name ?? studentName ?? '—'}
            {student?.code ? (
              <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-sm font-semibold text-muted ltr" dir="ltr">
                #{student.code}
              </span>
            ) : null}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : file && student ? (
          <div className="space-y-5">
            {/* Header actions: photo, parent WhatsApp + groups */}
            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const photo = resolvePhotoUrl(photoUrl ?? student?.photo_url)
                return photo ? (
                  <img
                    src={photo}
                    alt=""
                    className="h-12 w-12 rounded-full object-cover"
                  />
                ) : null
              })()}
              {parentWa ? (
                <a href={parentWa} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary' })}>
                    <MessageCircle className="h-4 w-4" /> {t.whatsappParent}
                </a>
              ) : (
                <span className="text-sm text-faint">{t.noParentPhone}</span>
              )}
              {/* Phase 22C: the file shows both phones, tapping one
                  dials it (display unchanged, href normalized). */}
              {(student.phone || student.parent_phone) && (
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                  {student.phone ? (
                    <span>
                      {t.studentPhone}: <PhoneLink value={student.phone} />
                    </span>
                  ) : null}
                  {student.parent_phone ? (
                    <span>
                      {t.parentPhone}: <PhoneLink value={student.parent_phone} />
                    </span>
                  ) : null}
                </span>
              )}
              <span className="text-sm text-muted">
                {file.groups.length === 0
                  ? '—'
                  : file.groups.map((g, i) => (
                      <span key={g.id}>
                        {i > 0 ? '، ' : ''}
                        {g.name} · <EnumLabel kind="grade" value={g.grade_level} />
                      </span>
                    ))}
              </span>
              <Button variant="secondary" onClick={openTransfer}>
                <ArrowLeftRight className="h-4 w-4" /> {t.transferStudentBtn}
              </Button>
            </div>

            {/* Phase 19: transfer to another group — the code never changes. */}
            {showTransfer && (
              <Card className="p-4">
                <h3 className="mb-2 font-semibold text-text">{t.transferTitle}</h3>
                {student.code && (
                  <p className="mb-3 rounded-xl bg-surface-muted px-3 py-2 text-sm text-text">
                    {t.studentCodeLabel}:{' '}
                    <span className="font-black ltr" dir="ltr">#{student.code}</span>
                    <span className="block text-xs text-muted">
                      {fmt(t.transferCodeStays, { code: student.code })}
                    </span>
                  </p>
                )}
                {file.groups.length > 1 && (
                  <div className="mb-3">
                    <Field label={t.transferFromGroup}>
                      <Select
                        value={fromGroupId}
                        onChange={(e) => setFromGroupId(e.target.value)}
                        className="w-56"
                      >
                        <option value="">{t.pickGroup}</option>
                        {file.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} · {gradeLabel(t, g.grade_level)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                )}
                {allGroups.filter((g) => !file.groups.some((fg) => fg.id === g.id)).length === 0 ? (
                  <p className="text-sm text-muted">{t.transferNoOtherGroups}</p>
                ) : (
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label={t.transferPickGroup}>
                      <Select
                        value={targetGroupId}
                        onChange={(e) => setTargetGroupId(e.target.value)}
                        className="w-56"
                      >
                        <option value="">{t.pickGroup}</option>
                        {allGroups
                          .filter((g) => !file.groups.some((fg) => fg.id === g.id))
                          .map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} · {gradeLabel(t, g.grade_level)}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <Button
                      onClick={() => void doTransfer()}
                      disabled={
                        transferBusy ||
                        !targetGroupId ||
                        (file.groups.length > 1 && !fromGroupId)
                      }
                    >
                      <ArrowLeftRight className="h-4 w-4" /> {t.transferStudentBtn}
                    </Button>
                    <Button variant="ghost" onClick={() => setShowTransfer(false)}>
                      {t.cancel}
                    </Button>
                  </div>
                )}
              </Card>
            )}

            {/* Attendance */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.fileAttendanceTitle}</h3>
              <p className="text-sm text-muted">
                {t.statusPresent}: {file.attendance.present} · {t.statusAbsent}:{' '}
                {file.attendance.absent} · {t.statusLate}: {file.attendance.late} ·{' '}
                {t.total}: {file.attendance.total}
                {file.attendance.rate_pct !== null &&
                  ` · ${t.attendanceRateLabel}: ${file.attendance.rate_pct}%`}
              </p>
              {file.attendance.recent.length > 0 && (
                <ul className="mt-2 divide-y divide-border text-sm">
                  {file.attendance.recent.slice(0, 8).map((r, i) => (
                    <li key={`${r.session_date}-${i}`} className="flex items-center justify-between py-1">
                      <span className="text-text ltr" dir="ltr">{r.session_date}</span>
                      <span className="text-muted">
                        {r.group_name ?? '—'} · {STATUS_LABEL[r.status] ?? r.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Exams */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.exams}</h3>
              {file.exams.length > 0 ? (
                <ul className="divide-y divide-border text-sm">
                  {file.exams.map((ex) => (
                    <li key={ex.exam_id} className="flex items-center justify-between py-1">
                      <span className="text-text">{ex.title}</span>
                      <span className="text-muted">
                        {ex.exam_date ? `${formatDate(ex.exam_date, lang)} · ` : ''}
                        <span className="ltr" dir="ltr">
                          {ex.marks} / {ex.total_marks}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noExamsYet} />
              )}
            </Card>

            {/* Fees */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.feesPaymentsTitle}</h3>
              {file.fees.length > 0 ? (
                <ul className="divide-y divide-border text-sm">
                  {file.fees.map((fee) => (
                    <li key={fee.id} className="flex items-center justify-between py-1">
                      <span className="text-text">{fee.description ?? t.feeStatus}</span>
                      <span className="text-muted">
                        {fee.due_date ? `${formatDate(fee.due_date, lang)} · ` : ''}
                        {formatMoney(fee.amount, lang)} ·{' '}
                        {fee.status === 'paid'
                          ? t.statusPaid
                          : fee.status === 'partial'
                            ? t.statusPartial
                            : t.statusUnpaid}{' '}
                        · {t.remainingBare}: {formatMoney(fee.balance, lang)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noFees} />
              )}
            </Card>

            {/* Homework */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.homework}</h3>
              {file.homework.length > 0 ? (
                <ul className="divide-y divide-border text-sm">
                  {file.homework.map((hw) => (
                    <li key={hw.homework_id} className="flex items-center justify-between py-1">
                      <span className="text-text">{hw.title}</span>
                      <span className="text-muted">
                        {hw.mark === 'pass'
                          ? t.homeworkMarkPass
                          : hw.mark === 'fail'
                            ? t.homeworkMarkFail
                            : hw.state === 'missing'
                              ? t.homeworkStateMissing
                              : hw.status}
                        {hw.grade !== null ? ` · ${hw.grade} / ${hw.total_marks}` : ''}
                        {hw.file_count ? ` · ${t.homeworkFilesTitle}: ${hw.file_count}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noHomeworkYet} />
              )}
            </Card>

            {/* Invite link */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.inviteTitle}</h3>
              {invite && inviteUrl ? (
                <div className="space-y-2">
                  <Input value={inviteUrl} readOnly dir="ltr" className="ltr text-left" aria-label={t.inviteTitle} />
                  <p className="text-xs text-muted">
                    {invite.expires_at
                      ? fmt(t.inviteExpires, { date: formatDate(invite.expires_at, lang) })
                      : ''}
                    {invite.used_at ? ` · ${t.inviteUsed}` : ''}
                    {invite.revoked_at ? ` · ${t.inviteRevokedLabel}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => void copyInviteLink(inviteUrl)}>
                      <Copy className="h-4 w-4" /> {t.copyLink}
                    </Button>
                    {inviteWa && (
                      <a href={inviteWa} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary' })}>
                          <MessageCircle className="h-4 w-4" /> {t.shareWhatsApp}
                      </a>
                    )}
                    <Button variant="ghost" onClick={() => void dropInvite()} disabled={busy}>
                      {t.revokeInvite}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label={t.groups}>
                    <Select
                      value={inviteGroupId}
                      onChange={(e) => setInviteGroupId(e.target.value)}
                      className="w-56"
                    >
                      {file.groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} · {gradeLabel(t, g.grade_level)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button onClick={() => void makeInvite()} disabled={busy || file.groups.length === 0}>
                    <Link2 className="h-4 w-4" /> {t.createInviteBtn}
                  </Button>
                </div>
              )}
            </Card>

            {/* Teacher notes */}
            <Card className="p-4">
              <h3 className="mb-2 font-semibold text-text">{t.notesTitle}</h3>
              <form onSubmit={submitNote} className="mb-3 flex gap-2">
                <Textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={t.addNotePlaceholder}
                  aria-label={t.addNotePlaceholder}
                  rows={2}
                  className="flex-1"
                />
                <Button type="submit" disabled={busy || !noteText.trim()}>
                  <UserPlus className="h-4 w-4" /> {t.addNoteBtn}
                </Button>
              </form>
              {file.notes.length > 0 ? (
                <ul className="divide-y divide-border text-sm">
                  {file.notes.map((n) => (
                    <li key={n.id} className="py-2">
                      {editingNoteId === n.id ? (
                        <div className="flex gap-2">
                          <Textarea
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            aria-label={t.notesTitle}
                            rows={2}
                            className="flex-1"
                          />
                          <div className="flex flex-col gap-2">
                            <Button
                              variant="secondary"
                              onClick={() => void saveEditedNote(n.id)}
                              disabled={busy}
                            >
                              <Check className="h-4 w-4" /> {t.save}
                            </Button>
                            <Button variant="ghost" onClick={() => setEditingNoteId(null)}>
                              {t.cancel}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-text">{n.note}</p>
                          <p className="mt-1 text-xs text-faint">
                            {n.teacher_name ?? ''} · {formatDate(n.created_at, lang)}
                          </p>
                          <div className="mt-1 flex gap-2">
                            <button
                              className="flex min-h-12 items-center gap-1 px-2 text-sm font-medium text-accent hover:underline"
                              onClick={() => {
                                setEditingNoteId(n.id)
                                setEditingText(n.note)
                              }}
                            >
                              <Pencil className="h-3 w-3" /> {t.edit}
                            </button>
                            <button
                              className="flex min-h-12 items-center gap-1 px-2 text-sm font-medium text-danger hover:underline"
                              onClick={() => setNoteToDelete(n.id)}
                            >
                              <Trash2 className="h-3 w-3" /> {t.delete}
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noNotes} />
              )}
            </Card>
          </div>
        ) : (
          <EmptyState />
        )}

        {/* Gap wave: guardian + student-account linking (was
            read-only list; POST/DELETE endpoints had no UI). */}
        <Card className="mt-5 p-4">
          <StudentLinksPanel orgId={orgId} studentId={studentId} />
        </Card>

        {/* Launch blocker: guardian consent status/history +
            record in-person consent (absent for roles the backend
            refuses, e.g. assistants). */}
        <Card className="mt-5 p-4">
          <StudentConsentSection
            orgId={orgId}
            studentId={studentId}
            canWithdraw={canWithdrawConsent}
          />
        </Card>
      </DialogContent>
      <ConfirmDialog
        open={noteToDelete !== null}
        onOpenChange={(open) => !open && setNoteToDelete(null)}
        title={t.deleteNoteConfirm}
        confirmLabel={t.delete}
        destructive
        busy={busy}
        onConfirm={async () => { if (noteToDelete) await removeNote(noteToDelete) }}
      />
    </Dialog>
  )
}
