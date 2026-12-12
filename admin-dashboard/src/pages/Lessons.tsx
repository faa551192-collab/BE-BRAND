import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PlayCircle, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { toast } from 'sonner'
import { DictionaryText } from '../components/SmartWidgets' // Phase 23A
import type { Group, LearningMaterial, Page } from '../lib/types'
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
  Spinner,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

function formatSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '—'
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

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
 */
export default function Lessons() {
  const { org, canManageStudents } = useAuth()
  const { t } = useLang()
  const [materials, setMaterials] = useState<Page<LearningMaterial> | null>(null)
  const [page, setPage] = useState(1)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showUpload, setShowUpload] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<LearningMaterial | null>(null)

  // Upload form.
  const [title, setTitle] = useState('')
  const [uploadGroupId, setUploadGroupId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  // Phase 20C: three lesson sources — upload, Drive link, YouTube link.
  const [sourceType, setSourceType] = useState<'upload' | 'drive' | 'youtube'>('upload')
  const [linkUrl, setLinkUrl] = useState('')

  const orgId = org?.organizationId

  const loadGroups = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      setGroups(data.items)
    } catch {
      setGroups([])
    }
  }, [orgId])

  const loadMaterials = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<LearningMaterial>>(
        `/learning-materials${qs({ organization_id: orgId, group_id: groupFilter || undefined, page, per_page: 20 })}`,
      )
      setMaterials(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupFilter, page])

  useEffect(() => {
    void loadGroups()
    void loadMaterials()
  }, [loadGroups, loadMaterials])

  const uploadMaterial = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || uploading) return
    setFormError(null)
    setSuccess(null)
    setUploading(true)
    try {
      if (sourceType !== 'upload') {
        // Phase 20C: Drive / YouTube link lesson — no file, the
        // backend validates the link and derives the embed URL.
        await api<LearningMaterial>(
          `/learning-materials/link${qs({ organization_id: orgId })}`,
          {
            method: 'POST',
            body: {
              title,
              source_type: sourceType,
              source_url: linkUrl,
              group_id: uploadGroupId || null,
            },
          },
        )
        setSuccess(t.lessonLinkAdded)
      } else {
        if (!file) return
        const form = new FormData()
        form.append('file', file)
        form.append('title', title)
        if (uploadGroupId) form.append('group_id', uploadGroupId)
        await api<LearningMaterial>(
          `/learning-materials/upload${qs({ organization_id: orgId })}`,
          { method: 'POST', formData: form },
        )
        setSuccess(t.lessonUploaded)
      }
      setTitle('')
      setUploadGroupId('')
      setFile(null)
      setLinkUrl('')
      setShowUpload(false)
      await loadMaterials()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setUploading(false)
    }
  }

  const deleteMaterial = async (m: LearningMaterial) => {
    if (!orgId || busy) return
    setBusy(true)
    setFormError(null)
    try {
      await api(`/learning-materials/${m.id}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      })
      toast.success(t.delete)
      await loadMaterials()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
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
        subtitle={t.lessonsSubtitle}
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                setTitle('')
                setShowUpload((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> {t.uploadLesson}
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
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {success}
        </div>
      )}

      {showUpload && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.uploadLessonTitle}</h2>
          <form onSubmit={uploadMaterial} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.lessonTitle}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </Field>
            <Field label={t.groupOrGeneral}>
              <Select value={uploadGroupId} onChange={(e) => setUploadGroupId(e.target.value)}>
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
              <Select
                value={sourceType}
                onChange={(e) =>
                  setSourceType(e.target.value as 'upload' | 'drive' | 'youtube')
                }
              >
                <option value="upload">{t.sourceUpload}</option>
                <option value="drive">{t.sourceDrive}</option>
                <option value="youtube">{t.sourceYoutube}</option>
              </Select>
            </Field>
            {sourceType === 'upload' ? (
              <Field label={t.videoFile}>
                <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text hover:bg-surface-muted">
                  {file ? file.name : t.importChooseFile}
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
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://…"
                  dir="ltr"
                  className="ltr text-left"
                  required
                />
              </Field>
            )}
            <div className="flex items-end gap-2">
              <Button
                type="submit"
                disabled={
                  uploading ||
                  (sourceType === 'upload' ? !file : !linkUrl.trim())
                }
              >
                {uploading
                  ? t.uploading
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
          <p className="mt-2 text-xs text-muted">{t.lessonSourceNote}</p>
        </Card>
      )}

      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorBox message={error} onRetry={() => void loadMaterials()} />
      ) : materials && materials.items.length > 0 ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th className="px-4 py-3 text-start font-medium">{t.tableLesson}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.tableDuration}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.tableSize}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {materials.items.map((m) => (
                  <tr key={m.id} className="border-b border-border">
                    <td className="px-4 py-3 font-medium text-text">
                      <DictionaryText text={m.title} />
                      <span className="mt-1 block text-xs font-normal text-muted">
                        {m.source_type === 'drive'
                          ? t.sourceDrive
                          : m.source_type === 'youtube'
                            ? t.sourceYoutube
                            : t.sourceUpload}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">{m.group_name ?? t.general}</td>
                    <td className="px-4 py-3 text-muted ltr" dir="ltr">
                      {formatDuration(m.duration_seconds) ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-muted ltr" dir="ltr">
                      {formatSize(m.file_size_bytes)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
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
            </table>
          </div>
          <Pagination page={page} perPage={20} total={materials.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState message={t.noLessonsYet} />
        </Card>
      )}
    </div>
  )
}
