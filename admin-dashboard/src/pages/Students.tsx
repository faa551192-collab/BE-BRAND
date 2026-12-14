import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  EMPTY_STUDENT_FORM,
  normalizeArabicSearch,
  studentFormToPayload,
  studentSchemaFor,
  type StudentFormValues,
} from '../lib/studentForm'
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import StudentFileDialog from '../components/StudentFileDialog'
import { StudentLinksPanel } from '../components/GapQuickWins'
import PhoneLink from '../components/PhoneLink'
import {
  buildReminderMessage,
  resolvePhotoUrl,
} from '../lib/phase20a'
import { whatsappUrl } from '../lib/whatsapp'
import { orgNameOrNeutral, useCurrentOrgIdentity } from '../lib/whiteLabel'
import { UnsupportedImageError, resizeImageFile } from '../lib/imageUpload'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
// TanStack Table v9 moved the v8 API to the /legacy entry point; the
// main entry is the new store-based API. The legacy entry is the
// documented v8-compatible surface — same columns, sorting, rows.
import { flexRender, type SortingState } from '@tanstack/react-table'
import {
  legacyCreateColumnHelper as createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useLegacyTable as useReactTable,
  type LegacyColumnDef,
} from '@tanstack/react-table/legacy'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, feeStatusLabel as feeStatusText, fmt, gradeLabel, useLang } from '../lib/i18n'
import { formatMoney } from '../lib/format'
import { useBranches, useStudents } from '../lib/queries'
import {
  useArchiveStudent,
  useBulkStudents,
  useCreateStudent,
  useDeleteStudent,
  useExportStudentsCsv,
  useGroupsPicker,
  useImportStudents,
  useRemoveStudentPhoto,
  useUnarchiveStudent,
  useUpdateStudent,
  useUploadStudentPhoto,
} from '../lib/queries-students'
import { UploadField } from '../components/UploadField'
import type { Branch, Student } from '../lib/types'
import {
  Button,
  Card,
  DateText,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  SkeletonRows,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DataTable } from '../components/DataTable'

const GRADES = ['1', '2', '3', '4', '5', '6', 'prep1', 'prep2', 'prep3', 'sec1', 'sec2', 'sec3']

/**
 * The five student fields, shared by the create form and the edit modal.
 * Validation lives in the Zod schema (lib/studentForm.ts); errors show
 * localized, under the field. `register` wires the input to react-hook-form.
 * Phase 17 Step 2: the branch select — '' means "the default branch"
 * on create; on edit it is prefilled with the student's branch.
 */
function StudentFormFields({
  form,
  branches,
}: {
  form: UseFormReturn<StudentFormValues>
  branches: Branch[]
}) {
  const { t } = useLang()
  const { register, formState: { errors } } = form
  // The branch being edited may have been deactivated since — it
  // stays selectable (its own rows keep it); other inactive branches
  // are disabled.
  const currentBranchId = form.watch('branch_id')
  return (
    <>
      <Field label={t.fullNameLabel} error={errors.full_name?.message}>
        <Input {...register('full_name')} autoComplete="name" />
      </Field>
      <Field label={t.studentCodeLabel} error={errors.code?.message}>
        <Input {...register('code')} dir="ltr" className="ltr text-left" placeholder={t.studentCodeHint} />
      </Field>
      <Field label={t.gradeLevelLabel} error={errors.grade_level?.message}>
        <Select {...register('grade_level')}>
          {GRADES.map((g) => (
            <option key={g} value={g}>
              {gradeLabel(t, g)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t.branchLabel}>
        <Select {...register('branch_id')}>
          <option value="">{t.defaultBranch}</option>
          {branches.map((b) => (
            <option
              key={b.id}
              value={b.id}
              disabled={!b.is_active && b.id !== currentBranchId}
            >
              {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
              {!b.is_active ? t.inactiveSuffix : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t.studentPhone} error={errors.phone?.message}>
        {/* Phase 22C: type="tel" + inputMode="tel" opens the numeric
            keyboard on phones. Validation/normalization unchanged
            (Phase 21 Arabic-Indic digits still handled by the schema). */}
        <Input {...register('phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
      </Field>
      <Field label={t.parentPhone} error={errors.parent_phone?.message}>
        <Input {...register('parent_phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
      </Field>
      <Field label={t.notesLabel} error={errors.notes?.message}>
        <Input {...register('notes')} />
      </Field>
    </>
  )
}

export default function Students() {
  const { org, role, canManageStudents, canManageOrg, canSeeFinance } = useAuth()
  const { t, lang } = useLang()
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [qInput, setQInput] = useState('')
  // Live search (debounced): with 200 students, typing must filter
  // without hunting for the Search button; submit still works too.
  useEffect(() => {
    const handle = setTimeout(() => {
      const next = normalizeArabicSearch(qInput)
      if (next !== q) {
        setQ(next)
        setPage(1)
      }
    }, 400)
    return () => clearTimeout(handle)
  }, [qInput, q])
  const [grade, setGrade] = useState('')
  // Phase 17 Step 2: '' = all branches.
  const [branch, setBranch] = useState('')
  // Phase 20A: active / archived / all (archived students are
  // hidden from the active list by default).
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived' | 'all'>('active')
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Student | null>(null)
  // Phase 20A: the FULL student file (row click) vs the simple edit
  // dialog (explicit edit button) — they are separate dialogs now.
  const [fileStudent, setFileStudent] = useState<Student | null>(null)
  const [importResult, setImportResult] = useState<string | null>(null)
  const [showImport, setShowImport] = useState(false)
  // Phase 20A: bulk selection (ids of the loaded page).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkGroupId, setBulkGroupId] = useState('')
  const [showWhatsapp, setShowWhatsapp] = useState(false)

  // Phase H3: one Hook Form instance for create + edit, validated by
  // the Zod schema (localized errors — rebuilt when the language
  // changes). No per-keystroke page re-renders.
  const schema = useMemo(() => studentSchemaFor(lang), [lang])
  const form = useForm<StudentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_STUDENT_FORM,
  })
  const { handleSubmit, reset: resetFormValues } = form

  const orgId = org?.organizationId
  // Identity-leak fix (Dec 14): WhatsApp reminders go out under
  // the current org's name, never a hardcoded platform brand.
  const { identity } = useCurrentOrgIdentity(orgId)
  const orgName = orgNameOrNeutral(identity, t.orgFallbackName)

  // Phase 17 Step 2: branches for the filter + the form selector.
  const branchesQ = useBranches(orgId)
  const branchesData = branchesQ.data
  const branches: Branch[] = branchesData?.items ?? []

  // Phase H1: the list is a cached query — revisiting the page (or
  // changing back from a detail) renders instantly from cache while a
  // background refetch keeps it fresh; no full-page spinner on revisit.
  const {
    data: students,
    isPending: loading,
    isError,
    error,
    refetch,
  } = useStudents(orgId, {
    q: q || undefined,
    grade_level: grade || undefined,
    branch_id: branch || undefined,
    // Phase 20A: archived students are hidden unless asked for.
    include_archived: archiveFilter === 'all' || undefined,
    archived_only: archiveFilter === 'archived' || undefined,
    page,
    per_page: 20,
  })
  const errorMessage = isError
    ? error instanceof Error
      ? apiErrorLabel(t, error.message)
      : t.unknownError
    : null
  // After a write, invalidate instead of re-fetching by hand: the query
  // refetches in the background and the list updates when data arrives.
  // Group A internals: every write is a mutation (lib/queries-students)
  // that invalidates the students/groups/hub families on success —
  // no manual refetch, and each section fails on its own.
  const groupsQ = useGroupsPicker(orgId)
  const groups = groupsQ.data ?? []
  const bulkMutation = useBulkStudents(orgId)
  const archiveMutation = useArchiveStudent(orgId)
  const unarchiveMutation = useUnarchiveStudent(orgId)
  const deleteMutation = useDeleteStudent(orgId)
  const createMutation = useCreateStudent(orgId)
  const updateMutation = useUpdateStudent(orgId)
  const photoUploadMutation = useUploadStudentPhoto(orgId)
  const photoRemoveMutation = useRemoveStudentPhoto(orgId)
  const importMutation = useImportStudents(orgId)
  const exportMutation = useExportStudentsCsv(orgId)
  const bulkBusy = bulkMutation.isPending

  // Phase H3: TanStack Table drives the list — sortable columns, rows
  // rendered from the table model. Sorting applies to the LOADED page
  // (20 rows): the backend list endpoint has no sort parameter, so a
  // server-wide sort is not possible without a backend change.
  const [sorting, setSorting] = useState<SortingState>([])
  // Typed as any-value columns: the four accessors return string and
  // string|null, and the table only needs a uniform column type.
  const columns: LegacyColumnDef<Student, any>[] = useMemo(() => {
    const helper = createColumnHelper<Student>()
    // Dec 12: supervision (incl. teacher, own students) sees fee
    // STATUS; remaining amount renders only when non-null (owner).
    const feeColumn: LegacyColumnDef<Student, any> | null =
      canSeeFinance || role === 'TEACHER'
      ? helper.accessor('fee_status', {
          header: t.feeStatusCol,
          enableSorting: false,
          cell: (info) => {
            const s = info.row.original
            if (s.fee_status == null) return '—'
            return (
              <span className="whitespace-nowrap">
                <span className="font-medium text-text">
                  {feeStatusText(t, s.fee_status)}
                </span>
                {s.fee_status !== 'none' && s.fee_remaining_piasters != null && (
                  <span className="block text-xs text-muted">
                    {fmt(t.feeRemainingShort, {
                      amount: formatMoney(s.fee_remaining_piasters, lang),
                    })}
                  </span>
                )}
              </span>
            )
          },
        })
      : null
    return [
      // Phase 20A: bulk selection (this page only).
      helper.display({
        id: 'select',
        header: () => (
          <label className="flex min-h-12 min-w-12 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            className="h-6 w-6 cursor-pointer accent-accent"
            aria-label={t.selectAll ?? ''}
            checked={
              (students?.items.length ?? 0) > 0 &&
              (students?.items ?? []).every((s) => selectedIds.has(s.id))
            }
            onChange={(e) => {
              const next = new Set(selectedIds)
              for (const s of students?.items ?? []) {
                if (e.target.checked) next.add(s.id)
                else next.delete(s.id)
              }
              setSelectedIds(next)
            }}
          />
          </label>
        ),
        cell: (info) => (
          <label
            className="flex min-h-12 min-w-12 cursor-pointer items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
          <input
            type="checkbox"
            className="h-6 w-6 cursor-pointer accent-accent"
            aria-label={info.row.original.full_name}
            checked={selectedIds.has(info.row.original.id)}
            onChange={(e) => {
              const next = new Set(selectedIds)
              if (e.target.checked) next.add(info.row.original.id)
              else next.delete(info.row.original.id)
              setSelectedIds(next)
            }}
            onClick={(e) => e.stopPropagation()}
          />
          </label>
        ),
      }),
      helper.accessor('full_name', {
        header: t.tableName,
        cell: (info) => {
          const s = info.row.original
          const photo = resolvePhotoUrl(s.photo_url)
          return (
            <span className="flex min-w-0 items-center gap-2 font-medium text-text">
              {photo ? (
                <img
                  src={photo}
                  alt=""
                  className="h-9 w-9 shrink-0 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-sm font-bold text-muted">
                  {s.full_name.trim().charAt(0) || '?'}
                </span>
              )}
              <span className="min-w-0 break-words">
                {s.full_name}
                {s.archived_at ? (
                  <span className="ms-2 whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
                    {t.archivedBadge}
                  </span>
                ) : null}
              </span>
            </span>
          )
        },
      }),
      // Phase 18: the teacher-assigned student code (unique per org).
      helper.accessor('code', {
        header: t.studentCodeLabel,
        cell: (info) => (
          <span dir="ltr" className="ltr">{info.getValue() ?? '—'}</span>
        ),
      }),
      helper.accessor('grade_level', {
        header: t.gradeCol,
        cell: (info) => gradeLabel(t, info.getValue()),
      }),
      // Phase 17 Step 2: the branch name ('' when the branch list
      // has not loaded yet — the id is still there).
      helper.accessor('branch_id', {
        header: t.branchLabel,
        cell: (info) =>
          (() => {
            const name = branches.find((b) => b.id === info.getValue())?.name
            if (!name) return '—'
            return name === 'Main' || name === 'Main branch' ? t.mainBranch : name
          })(),
      }),
      helper.accessor('phone', {
        header: t.phone,
        enableSorting: false,
        // Phase 22C: the number taps to call (display unchanged).
        cell: (info) => <PhoneLink value={info.getValue()} />,
      }),
      helper.accessor('parent_phone', {
        header: t.parentPhone,
        enableSorting: false,
        cell: (info) => <PhoneLink value={info.getValue()} />,
      }),
      // Phase 20A: fee status column (paid/remaining) — only for
      // callers who may see money (owner/admin; the API returns
      // nulls for teachers, so the column is hidden for them).
      ...(feeColumn ? [feeColumn] : []),
      // Phase 20A: explicit edit button — the row click opens the
      // FULL student file, the button opens the simple edit dialog.
      helper.display({
        id: 'actions',
        header: () => <span>{t.actions}</span>,
        cell: (info) => (
          <button
            type="button"
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-surface-muted hover:text-text"
            onClick={(e) => {
              e.stopPropagation()
              openDetail(info.row.original)
            }}
          >
            <Pencil className="h-4 w-4" /> {t.editStudentBtn}
          </button>
        ),
      }),
    ]
  }, [branches, students, selectedIds, lang, canSeeFinance, role])
  const table = useReactTable({
    data: students?.items ?? [],
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })


  const openDetail = (s: Student) => {
    setSelected(s)
    resetFormValues({
      full_name: s.full_name,
      code: s.code ?? '',
      // Student.grade_level is a plain string; the form schema narrows
      // it to the known grade enum (the Select only offers those).
      grade_level: s.grade_level as StudentFormValues['grade_level'],
      phone: s.phone ?? '',
      parent_phone: s.parent_phone ?? '',
      notes: s.notes ?? '',
      branch_id: s.branch_id,
    })
  }

  const closeDetail = () => {
    setSelected(null)
  }

  const selectedStudents = (students?.items ?? []).filter((s) =>
    selectedIds.has(s.id),
  )

  const bulkMove = async () => {
    if (!orgId || selectedIds.size === 0 || !bulkGroupId) return
    setFormError(null)
    try {
      const result = await bulkMutation.mutateAsync({
        student_ids: [...selectedIds],
        action: 'move_group',
        group_id: bulkGroupId,
      })
      setSelectedIds(new Set())
      toast.success(fmt(t.bulkMoved, { count: result.moved?.length ?? 0 }))
      if (result.skipped.length > 0) {
        toast.info(fmt(t.bulkSkippedSome, { count: result.skipped.length }))
      }
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const bulkArchive = async () => {
    if (!orgId || selectedIds.size === 0) return
    setFormError(null)
    try {
      const result = await bulkMutation.mutateAsync({
        student_ids: [...selectedIds],
        action: 'archive',
      })
      setSelectedIds(new Set())
      toast.success(fmt(t.bulkArchived, { count: result.archived?.length ?? 0 }))
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const archiveOne = async (s: Student) => {
    if (!orgId) return
    setFormError(null)
    try {
      await archiveMutation.mutateAsync(s.id)
      closeDetail()
      toast.success(t.studentArchived)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const unarchiveOne = async (s: Student) => {
    if (!orgId) return
    setFormError(null)
    try {
      const updated = await unarchiveMutation.mutateAsync(s.id)
      setSelected(updated)
      toast.success(t.studentUnarchived)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // Photo upload goes through the shared UploadField (progress +
  // thumbnail + retry-in-place); it owns the file row, this owns the
  // request. Errors throw so UploadField keeps the file for retry.
  const uploadPhoto = async (
    file: File,
    onProgress: (percent: number) => void,
  ) => {
    if (!orgId || !selected) throw new Error(t.unknownError)
    const updated = await photoUploadMutation.mutateAsync({
      studentId: selected.id,
      file,
      onProgress,
    })
    setSelected(updated)
    toast.success(t.photoUploaded)
  }

  const removePhoto = async () => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      const updated = await photoRemoveMutation.mutateAsync(selected.id)
      setSelected(updated)
      toast.success(t.photoRemoved)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const resetForm = () => {
    resetFormValues(EMPTY_STUDENT_FORM)
    setFormError(null)
  }

  const createStudent = async (values: StudentFormValues) => {
    if (!orgId) return
    setFormError(null)
    try {
      await createMutation.mutateAsync(studentFormToPayload(values))
      resetForm()
      setShowCreate(false)
      toast.success(t.studentAdded)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const updateStudent = async (values: StudentFormValues) => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      const updated = await updateMutation.mutateAsync({
        studentId: selected.id,
        payload: studentFormToPayload(values),
      })
      setSelected(updated)
      toast.success(t.saveChanges)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const deleteStudent = async () => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      await deleteMutation.mutateAsync(selected.id)
      closeDetail()
      toast.success(t.studentDeleted)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const [pendingConfirm, setPendingConfirm] = useState<'bulk' | 'archive' | 'delete' | null>(null)
  const exportCsv = async () => {
    if (!orgId || exportMutation.isPending) return
    try {
      const blob = await exportMutation.mutateAsync()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'students.csv'
      a.click()
      URL.revokeObjectURL(url)
      toast.success(t.smartExportDone)
    } catch {
      setFormError(t.exportFailed)
    }
  }

  // Import via UploadField: progress + retry-in-place; a failure
  // throws so the file row stays with its Arabic error.
  const importFile = async (
    file: File,
    onProgress: (percent: number) => void,
  ) => {
    if (!orgId) throw new Error(t.unknownError)
    setImportResult(null)
    setFormError(null)
    const result = await importMutation.mutateAsync({ file, onProgress })
    const message = fmt(
      result.created === 1 ? t.studentsImportedOne : t.studentsImportedOther,
      { count: result.created },
    )
    setImportResult(message)
    toast.success(message)
  }

  // Step 5: a ready-made template with the exact columns the
  // backend validator accepts (full_name + grade_level required).
  const downloadImportTemplate = () => {
    const csv =
      'full_name,grade_level,phone,parent_phone,notes\n' +
      'Ahmed Hassan,prep3,01000000000,01100000000,\n'
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'students-import-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!orgId) {
    return <PageHeader title={t.students} subtitle={t.noOrgShort} />
  }

  return (
    <div>
      <ConfirmDialog open={pendingConfirm !== null} onOpenChange={(o) => !o && setPendingConfirm(null)} title={pendingConfirm === 'delete' ? t.deleteStudentConfirm : fmt(t.archiveConfirm, { count: pendingConfirm === 'bulk' ? selectedIds.size : 1 })} destructive busy={bulkBusy || archiveMutation.isPending || deleteMutation.isPending} onConfirm={async () => { if (pendingConfirm === 'bulk') await bulkArchive(); else if (pendingConfirm === 'archive' && selected) await archiveOne(selected); else if (pendingConfirm === 'delete') await deleteStudent(); setPendingConfirm(null) }} />
      <PageHeader
        title={t.students}
        subtitle={t.studentsSubtitle}
        actions={
          <>
            <Button variant="secondary" disabled={exportMutation.isPending} onClick={() => void exportCsv()}>
              <Download className="h-4 w-4" /> {t.exportCsv}
            </Button>
            {canManageOrg && (
              <>
                <Button
                  variant="secondary"
                  aria-expanded={showImport}
                  onClick={() => setShowImport((v) => !v)}
                >
                  <Upload className="h-4 w-4" /> {t.importExcel}
                </Button>
              </>
            )}
            {canManageStudents && (
              <Button
                onClick={() => {
                  resetForm()
                  setShowCreate((v) => !v)
                }}
              >
                <Plus className="h-4 w-4" /> {t.addStudent}
              </Button>
            )}
          </>
        }
      />

      {showImport && canManageOrg && (
        <Card className="mb-4 p-4">
          <h2 className="mb-1 font-bold text-text">{t.importExcel}</h2>
          <p className="mb-3 text-sm text-muted">
            {t.importPanelBody}
          </p>
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
            <UploadField
              label={t.importChooseFile}
              accept=".xlsx,.xls,.csv"
              onUpload={importFile}
              formatError={(err) =>
                err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
              }
            />
            <Button variant="secondary" onClick={downloadImportTemplate}>
              {t.importTemplate}
            </Button>
            <Button variant="ghost" onClick={() => setShowImport(false)}>
              {t.cancel}
            </Button>
          </div>
        </Card>
      )}
      {importResult && (
        <div role="status" className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success-soft-text">
          {importResult}
        </div>
      )}
      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {formError}
        </div>
      )}
      {branchesQ.isError && (
        <div className="mb-4">
          <ErrorBox
            message={branchesQ.error instanceof Error ? apiErrorLabel(t, branchesQ.error.message) : t.unknownError}
            onRetry={() => void branchesQ.refetch()}
          />
        </div>
      )}

      {loading && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {students && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.students}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{students.total}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.branchesHeading}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{branches.length}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.groups}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{groups.length}</bdi></p>
            </div>
          </div>
          {students.items.length > 0 && (
            <div className="bb-avatars mt-3" aria-hidden="true">
              {students.items.slice(0, 5).map((s) => {
                const photo = resolvePhotoUrl(s.photo_url)
                return photo ? (
                  <img key={s.id} src={photo} alt="" className="h-9 w-9 object-cover" />
                ) : (
                  <span
                    key={s.id}
                    className="flex h-9 w-9 items-center justify-center bg-surface text-sm font-bold text-accent-strong"
                  >
                    {s.full_name.trim().charAt(0) || '?'}
                  </span>
                )
              })}
            </div>
          )}
        </Card>
      )}

      <Card className="mb-4 p-4">
        <form
          className="grid grid-cols-2 items-center gap-3 sm:flex sm:flex-wrap"
          onSubmit={(e) => {
            e.preventDefault()
            // Phase 22C: normalize Arabic letter variants in the query
            // (أ/ا، ة/ه، ى/ي) — the backend normalizes the stored
            // values the same way, so variants match either way.
            setQ(normalizeArabicSearch(qInput))
            setPage(1)
          }}
        >
          <div className="relative col-span-2 min-w-0 flex-1 sm:min-w-56">
            <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder={t.searchByName}
              aria-label={t.searchByName}
              className="ps-9"
            />
          </div>
          <Select value={grade} onChange={(e) => { setGrade(e.target.value); setPage(1); setSelectedIds(new Set()) }} className="w-full sm:w-40" aria-label={t.gradeCol}>
            <option value="">{t.allGrades}</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {gradeLabel(t, g)}
              </option>
            ))}
          </Select>
          <Select
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value)
              setPage(1)
              setSelectedIds(new Set())
            }}
            className="w-full sm:w-44"
            aria-label={t.filterByBranch}
          >
            <option value="">{t.allBranches}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
              </option>
            ))}
          </Select>
          <Select
            value={archiveFilter}
            onChange={(e) => {
              setArchiveFilter(e.target.value as 'active' | 'archived' | 'all')
              setPage(1)
              setSelectedIds(new Set())
            }}
            className="w-full sm:w-36"
            aria-label={t.showArchived}
          >
            <option value="active">{t.showActive}</option>
            <option value="archived">{t.showArchived}</option>
            <option value="all">{t.showAllStudents}</option>
          </Select>
          <Button type="submit" className="col-span-2 sm:col-span-1">{t.searchBtn}</Button>
        </form>
      </Card>

      {selectedIds.size > 0 && (
        <Card className="mb-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-text">
              {fmt(
                selectedIds.size === 1 ? t.selectedCountOne : t.selectedCountOther,
                { count: selectedIds.size },
              )}
            </span>
            {groupsQ.isError ? (
              <span className="flex items-center gap-2 text-sm text-danger">
                {t.error}
                <Button variant="secondary" onClick={() => void groupsQ.refetch()}>
                  {t.retry}
                </Button>
              </span>
            ) : (
            <Select
              value={bulkGroupId}
              onChange={(e) => setBulkGroupId(e.target.value)}
              className="w-full sm:w-52"
              aria-label={t.bulkMoveToGroup}
            >
              <option value="">{t.bulkMoveToGroup}…</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
            )}
            <Button
              variant="secondary"
              disabled={!bulkGroupId || bulkBusy || groupsQ.isPending}
              onClick={() => void bulkMove()}
            >
              {t.bulkMoveToGroup}
            </Button>
            {canManageOrg && (
              <Button
                variant="secondary"
                disabled={bulkBusy}
                onClick={() => setPendingConfirm('bulk')}
              >
                <Archive className="h-4 w-4" /> {t.bulkArchive}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => setShowWhatsapp(true)}
            >
              <MessageCircle className="h-4 w-4" /> {t.bulkWhatsapp}
            </Button>
            <Button variant="ghost" onClick={() => setSelectedIds(new Set())}>
              {t.cancel}
            </Button>
          </div>
        </Card>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addStudentTitle}</h2>
          <form onSubmit={handleSubmit(createStudent)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StudentFormFields form={form} branches={branches} />
            {formError && (
              <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text sm:col-span-2">
                {formError}
              </div>
            )}
            <div className="sticky bottom-20 z-10 flex items-end gap-2 bg-surface/95 py-2 backdrop-blur sm:static sm:bg-transparent sm:py-0">
              <Button type="submit" className="min-h-12 flex-1 sm:flex-none" disabled={form.formState.isSubmitting}>{t.saveStudent}</Button>
              <Button variant="secondary" className="min-h-12" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Card className="p-4">
          <SkeletonRows rows={5} />
        </Card>
      ) : errorMessage && !students ? (
        <ErrorBox message={errorMessage} onRetry={() => void refetch()} />
      ) : students && students.items.length > 0 ? (
        <Card>
          <DataTable label={t.students} minWidthClassName="min-w-[36rem]" stickyColumn={2} className="rounded-t-[2rem]">
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className="border-b border-border text-start text-muted"
                  >
                    {headerGroup.headers.map((header) => (
                      <th scope="col"
                        key={header.id}
                        className={`px-3 py-3.5 text-start font-medium sm:px-4 ${
                          ['grade_level', 'branch_id', 'phone', 'parent_phone'].includes(header.column.id)
                            ? 'hidden md:table-cell'
                            : ''
                        }`}
                      >
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex min-h-12 items-center gap-1 font-medium text-muted hover:text-text"
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            {header.column.getIsSorted() === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5" />
                            ) : header.column.getIsSorted() === 'desc' ? (
                              <ArrowDown className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                            )}
                          </button>
                        ) : (
                          flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )
                        )}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className="cursor-pointer border-b border-border hover:bg-surface-muted"
                    // Phase 20A: one click opens the FULL student
                    // file; the edit button opens the simple form.
                    onClick={() => setFileStudent(row.original)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={`px-3 py-3.5 text-muted sm:px-4 ${
                          ['grade_level', 'branch_id', 'phone', 'parent_phone'].includes(cell.column.id)
                            ? 'hidden md:table-cell'
                            : ''
                        }`}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
          </DataTable>
          <Pagination page={page} perPage={20} total={students.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState
            message={t.empty}
            action={
              q || grade || branch || archiveFilter !== 'active' ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQ(''); setQInput(''); setGrade(''); setBranch('')
                    setArchiveFilter('active'); setPage(1)
                  }}
                >
                  {t.viewAll}
                </Button>
              ) : canManageStudents ? (
                <Button onClick={() => { resetForm(); setShowCreate(true) }}>
                  <Plus className="h-4 w-4" /> {t.addStudent}
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && closeDetail()}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{selected.full_name}</DialogTitle>
            </DialogHeader>
            {/* Phase 20A: student photo — gallery or camera. */}
            <div className="mb-4 flex flex-wrap items-center gap-3">
              {(() => {
                const photo = resolvePhotoUrl(selected.photo_url)
                return photo ? (
                  <img
                    src={photo}
                    alt=""
                    className="h-16 w-16 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-muted text-xl font-bold text-muted">
                    {selected.full_name.trim().charAt(0) || '?'}
                  </span>
                )
              })()}
              <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
                <UploadField
                  label={t.uploadPhoto}
                  accept="image/*"
                  hideDone
                  prepare={(f) => resizeImageFile(f, 512)}
                  onUpload={uploadPhoto}
                  formatError={(err) =>
                    err instanceof UnsupportedImageError
                      ? t.imageUnsupported
                      : err instanceof Error
                        ? apiErrorLabel(t, err.message)
                        : t.unknownError
                  }
                />
                <UploadField
                  label={t.takePhoto}
                  accept="image/*"
                  capture="environment"
                  hideDone
                  prepare={(f) => resizeImageFile(f, 512)}
                  onUpload={uploadPhoto}
                  formatError={(err) =>
                    err instanceof UnsupportedImageError
                      ? t.imageUnsupported
                      : err instanceof Error
                        ? apiErrorLabel(t, err.message)
                        : t.unknownError
                  }
                />
                {selected.photo_url && (
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={photoRemoveMutation.isPending}
                    onClick={() => void removePhoto()}
                  >
                    <Trash2 className="h-4 w-4" /> {t.removePhoto}
                  </Button>
                )}
              </div>
            </div>
            <form onSubmit={handleSubmit(updateStudent)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StudentFormFields form={form} branches={branches} />
              <div className="flex flex-wrap items-end gap-2">
                {canManageStudents && <Button type="submit" disabled={form.formState.isSubmitting}>{t.saveChanges}</Button>}
                {canManageOrg && (
                  selected.archived_at ? (
                    <Button variant="secondary" type="button" disabled={unarchiveMutation.isPending} onClick={() => void unarchiveOne(selected)}>
                      {t.unarchiveStudentBtn}
                    </Button>
                  ) : (
                    <Button variant="secondary" type="button" onClick={() => setPendingConfirm('archive')}>
                      <Archive className="h-4 w-4" /> {t.archiveStudentBtn}
                    </Button>
                  )
                )}
                {canManageOrg && (
                  <Button variant="danger" type="button" onClick={() => setPendingConfirm('delete')}>
                    {t.deleteStudent}
                  </Button>
                )}
              </div>
            </form>

            <div className="mt-6 border-t border-border pt-4">
              {orgId && <StudentLinksPanel orgId={orgId} studentId={selected.id} />}
              <p className="mt-4 text-xs text-faint">
                {t.createdAt}: <DateText iso={selected.created_at} />
              </p>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Phase 20A: one click on a row opens the FULL student file. */}
      {fileStudent && orgId && (
        <StudentFileDialog
          orgId={orgId}
          studentId={fileStudent.id}
          studentName={fileStudent.full_name}
          photoUrl={fileStudent.photo_url ?? null}
          canWithdrawConsent={canManageOrg}
          onClose={() => setFileStudent(null)}
        />
      )}

      {/* Phase 20A: bulk WhatsApp reminder — one wa.me link per
          selected student, prefilled with the remaining amount.
          Sending is manual: WhatsApp is not an automatic
          notification channel, so the teacher taps each chat. */}
      {showWhatsapp && (
        <Dialog open onOpenChange={(v) => !v && setShowWhatsapp(false)}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{t.whatsappReminderTitle}</DialogTitle>
            </DialogHeader>
            <p className="mb-3 text-sm text-muted">{t.whatsappReminderHint}</p>
            <ul className="space-y-2">
              {selectedStudents.map((s) => {
                const url = whatsappUrl(
                  s.parent_phone,
                  buildReminderMessage(
                    {
                      studentName: s.full_name,
                      amountText:
                        s.fee_remaining_piasters != null
                          ? formatMoney(s.fee_remaining_piasters, lang)
                          : '',
                      dueText: null,
                      orgName,
                    },
                    t,
                  ),
                )
                return (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                  >
                    <span className="min-w-0 break-words text-sm font-medium text-text">
                      {s.full_name}
                      <span dir="ltr" className="ms-2 text-muted">
                        {/* Phase 22C: the parent number taps to call. */}
                        {s.parent_phone ? (
                          <PhoneLink value={s.parent_phone} />
                        ) : (
                          t.noParentPhoneShort
                        )}
                      </span>
                    </span>
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full bg-whatsapp px-3 py-1.5 text-sm font-medium text-on-whatsapp hover:opacity-90"
                      >
                        <MessageCircle className="h-4 w-4" /> {t.whatsappReminderBtn}
                      </a>
                    ) : (
                      <span className="text-xs text-faint">
                        {t.noParentPhoneForReminder}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
