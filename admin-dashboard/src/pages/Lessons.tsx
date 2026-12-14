import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PlayCircle, Plus, Trash2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatFileSize } from '../lib/format'
import { isVideoUploadEnabled } from '../lib/featureFlags'
import { useLessons } from '../lib/queries'
import { useGroupsPicker } from '../lib/queries-students'
import {
  useCreateLessonLink,
  useDeleteLesson,
  useUploadLesson,
} from '../lib/queries-finance'
import { toast } from 'sonner'
import { DictionaryText } from '../components/SmartWidgets' // Phase 23A
import { DataTable } from '../components/DataTable'
import type { LearningMaterial } from '../lib/types'
import {
  Badge,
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
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

function formatDuration(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Lessons page (Phase 17 Step 7): the lesson/material upload UI the
 * audit found missing — POST /learning-materials/upload existed but
 * no page called it. Teachers upload a video for one of their own
 * groups (title + group + file); owners/admins upload org-wide or to
 * any group. The backend transcodes with ffmpeg at upload time and
 * burns the "BE BRAND | <org>" watermark into the pixels (Phase 17
 * Step 6, D-05), so only real video files are accepted and the upload
 * takes a few seconds — the button shows that state. Every row links
 * to the signed watch page and can be deleted; there are no dead
 * buttons. Students and parents do not upload — they watch from
 * their home pages.
 *
 * Video upload is behind VITE_VIDEO_UPLOAD_ENABLED (default OFF,
 * owner decision — see lib/featureFlags): with the flag off the
 * form is link-only (YouTube / Drive), the upload option and file
 * field are hidden, and no upload request can be submitted. The
 * upload code below is kept intact for re-enabling; lessons that
 * were already uploaded keep listing and playing either way.
 */
export default function Lessons() {
  const { org, canManageStudents } = useAuth()
  const { t, lang } = useLang()
  const videoUploadEnabled = isVideoUploadEnabled()
  const orgId = org?.organizationId
  const [page, setPage] = useState(1)
  const [groupFilter, setGroupFilter] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [showUpload, setShowUpload] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<LearningMaterial | null>(null)
  const [file, setFile] = useState<File | null>(null)

  const groupsQ = useGroupsPicker(orgId)
  const groups = groupsQ.data ?? []
  const materialsQ = useLessons(orgId, {
    group_id: groupFilter || undefined,
    page,
    per_page: 20,
  })
  const materials = materialsQ.data ?? null
  const listError = materialsQ.isError
    ? materialsQ.error instanceof Error
      ? apiErrorLabel(t, materialsQ.error.message)
      : t.unknownError
    : null

  const createLinkM = useCreateLessonLink(orgId)
  const uploadLessonM = useUploadLesson(orgId)
  const deleteLessonM = useDeleteLesson(orgId)
  const uploading = createLinkM.isPending || uploadLessonM.isPending
  const busy = deleteLessonM.isPending

  // Upload form: RHF + Zod (Students pattern); the file itself stays
  // in state (a File is not a form value worth serialising).
  const lessonSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.lessonTitleRequired),
        groupId: z.string(),
        // Phase 20C: three lesson sources — upload, Drive, YouTube.
        sourceType: z.enum(['upload', 'drive', 'youtube']),
        linkUrl: z.string(),
      }),
    [t],
  )
  type LessonFormValues = z.infer<typeof lessonSchema>
  const lessonForm = useForm<LessonFormValues>({
    resolver: zodResolver(lessonSchema),
    defaultValues: {
      title: '',
      groupId: '',
      sourceType: videoUploadEnabled ? 'upload' : 'youtube',
      linkUrl: '',
    },
  })
  const sourceType = lessonForm.watch('sourceType')
  const linkUrl = lessonForm.watch('linkUrl')

  const uploadMaterial = lessonForm.handleSubmit(async (values) => {
    if (!orgId || uploading) return
    // Flag off: upload is unreachable from the UI; guard anyway so
    // no code path can submit an upload while it is disabled.
    if (values.sourceType === 'upload' && (!videoUploadEnabled || !file)) return
    setFormError(null)
    try {
      if (values.sourceType !== 'upload') {
        // Phase 20C: Drive / YouTube link lesson — no file, the
        // backend validates the link and derives the embed URL.
        await createLinkM.mutateAsync({
          title: values.title.trim(),
          source_type: values.sourceType,
          source_url: values.linkUrl,
          group_id: values.groupId || null,
        })
        toast.success(t.lessonLinkAdded)
      } else if (file) {
        await uploadLessonM.mutateAsync({
          title: values.title.trim(),
          groupId: values.groupId,
          file,
        })
        toast.success(t.lessonUploaded)
      }
      lessonForm.reset({
        title: '',
        groupId: '',
        sourceType: videoUploadEnabled ? 'upload' : 'youtube',
        linkUrl: '',
      })
      setFile(null)
      setShowUpload(false)
    } catch (err) {
      const message =
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
      setFormError(message)
    }
  })

  const deleteMaterial = async (m: LearningMaterial) => {
    if (!orgId || busy) return
    setFormError(null)
    try {
      await deleteLessonM.mutateAsync(m.id)
      toast.success(t.delete)
    } catch (err) {
      const message =
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
      setFormError(message)
      toast.error(message)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.lessons} subtitle={t.noOrgShort} />
  }

  return (
    <div>
      <ConfirmDialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)} title={pendingDelete ? fmt(t.deleteLessonConfirm, { title: pendingDelete.title }) : ''} destructive busy={busy} onConfirm={async () => { if (pendingDelete) await deleteMaterial(pendingDelete); setPendingDelete(null) }} />
      <PageHeader
        title={t.lessons}
        subtitle={videoUploadEnabled ? t.lessonsSubtitle : t.lessonsSubtitleLinkOnly}
        actions={
          canManageStudents ? (
            <Button
              onClick={() => setShowUpload((v) => !v)}
            >
              <Plus className="h-4 w-4" /> {videoUploadEnabled ? t.uploadLesson : t.addLesson}
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-4 p-4">
        <Field label={t.filterByGroup}>
          <Select value={groupFilter} onChange={(e) => { setGroupFilter(e.target.value); setPage(1) }} className="w-full sm:w-64">
            <option value="">{t.allGroupsPlusGeneral}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {gradeLabel(t, g.grade_level)}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {formError}
        </div>
      )}

      {showUpload && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">
            {videoUploadEnabled ? t.uploadLessonTitle : t.addLessonLinkTitle}
          </h2>
          <form onSubmit={uploadMaterial} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.lessonTitle} error={lessonForm.formState.errors.title?.message}>
              <Input {...lessonForm.register('title')} />
            </Field>
            <Field label={t.groupOrGeneral}>
              <Select {...lessonForm.register('groupId')}>
                <option value="">{t.generalLesson}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {gradeLabel(t, g.grade_level)}
                  </option>
                ))}
              </Select>
            </Field>
            {/* Phase 20C: three lesson sources. */}
            <Field label={t.lessonSource}>
              <Select {...lessonForm.register('sourceType')}>
                {videoUploadEnabled && (
                  <option value="upload">{t.sourceUpload}</option>
                )}
                <option value="drive">{t.sourceDrive}</option>
                <option value="youtube">{t.sourceYoutube}</option>
              </Select>
            </Field>
            {sourceType === 'upload' ? (
              <Field label={t.videoFile}>
                <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text hover:bg-surface-muted">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{file ? file.name : t.importChooseFile}</span>
                  <input
                    type="file"
                    accept="video/*"
                    className="hidden"
                    aria-label={t.videoFile}
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </Field>
            ) : (
              <Field label={t.lessonLinkUrl}>
                <Input
                  {...lessonForm.register('linkUrl')}
                  placeholder="https://…"
                  dir="ltr"
                  className="ltr text-left"
                />
              </Field>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <Button
                type="submit"
                disabled={
                  uploading ||
                  (sourceType === 'upload' ? !file : !linkUrl.trim())
                }
              >
                {uploading
                  ? sourceType === 'upload'
                    ? t.uploading
                    : t.addingLesson
                  : sourceType === 'upload'
                    ? t.uploadLessonBtn
                    : t.addLessonLink}
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => setShowUpload(false)}
                disabled={uploading}
              >
                {t.cancel}
              </Button>
            </div>
          </form>
          <p className="mt-3 text-xs text-muted">
            {sourceType === 'upload'
              ? t.videoProcessingNote
              : sourceType === 'drive'
                ? t.lessonLinkHintDrive
                : t.lessonLinkHintYoutube}
          </p>
          <p className="mt-2 text-xs text-muted">
            {videoUploadEnabled ? t.lessonSourceNote : t.lessonSourceNoteLinkOnly}
          </p>
        </Card>
      )}

      {materialsQ.isPending ? (
        <SkeletonRows rows={4} />
      ) : listError ? (
        <ErrorBox message={listError} onRetry={() => void materialsQ.refetch()} />
      ) : materials && materials.items.length > 0 ? (
        <Card>
          <DataTable label={t.lessons} minWidthClassName="min-w-[36rem]">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableLesson}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableDuration}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableSize}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {materials.items.map((m) => (
                  <tr key={m.id} className="border-b border-border">
                    <td className="min-w-[10rem] break-words px-4 py-3 font-medium text-text">
                      <DictionaryText text={m.title} />
                      <span className="mt-1 block">
                        <Badge>
                          {m.source_type === 'drive'
                            ? t.sourceDrive
                            : m.source_type === 'youtube'
                              ? t.sourceYoutube
                              : t.sourceUpload}
                        </Badge>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">{m.group_name ?? t.general}</td>
                    <td className="px-4 py-3 text-muted ltr" dir="ltr">
                      {formatDuration(m.duration_seconds) ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {m.file_size_bytes ? (
                        <bdi>{formatFileSize(m.file_size_bytes, lang)}</bdi>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          to={`/watch/${m.id}`}
                          className="inline-flex min-h-12 items-center gap-1 text-sm font-semibold text-text underline-offset-4 hover:underline"
                        >
                          <PlayCircle className="h-4 w-4" /> {t.watch}
                        </Link>
                        {canManageStudents && (
                          <button
                            type="button"
                            className="inline-flex min-h-12 items-center gap-1 text-sm font-semibold text-danger underline-offset-4 hover:underline"
                            onClick={() => setPendingDelete(m)}
                          >
                            <Trash2 className="h-4 w-4" /> {t.delete}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTable>
          <Pagination page={page} perPage={20} total={materials.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState message={videoUploadEnabled ? t.noLessonsYet : t.noLessonsYetLinkOnly} />
        </Card>
      )}
    </div>
  )
}
