import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  EMPTY_STUDENT_FORM,
  studentFormToPayload,
  studentSchema,
  type StudentFormValues,
} from '../lib/studentForm'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Plus,
  Search,
  Upload,
} from 'lucide-react'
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
import { useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { api, getAccessToken, qs, API_URL } from '../lib/api'
import { useInvalidateStudents, useStudents } from '../lib/queries'
import type { Guardian, Student } from '../lib/types'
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
} from '../components/ui'

const GRADES = ['1', '2', '3', '4', '5', '6', 'prep1', 'prep2', 'prep3', 'sec1', 'sec2', 'sec3']

/**
 * The five student fields, shared by the create form and the edit modal.
 * Validation lives in the Zod schema (lib/studentForm.ts); errors show
 * in Arabic under the field. `register` wires the input to react-hook-form.
 */
function StudentFormFields({ form }: { form: UseFormReturn<StudentFormValues> }) {
  const { register, formState: { errors } } = form
  return (
    <>
      <Field label="الاسم الكامل">
        <Input {...register('full_name')} />
        {errors.full_name && (
          <p className="mt-1 text-xs font-medium text-danger">{errors.full_name.message}</p>
        )}
      </Field>
      <Field label="الصف الدراسي">
        <Select {...register('grade_level')}>
          {GRADES.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </Select>
        {errors.grade_level && (
          <p className="mt-1 text-xs font-medium text-danger">{errors.grade_level.message}</p>
        )}
      </Field>
      <Field label="هاتف الطالب">
        <Input {...register('phone')} dir="ltr" className="ltr text-left" />
        {errors.phone && (
          <p className="mt-1 text-xs font-medium text-danger">{errors.phone.message}</p>
        )}
      </Field>
      <Field label="هاتف ولي الأمر">
        <Input {...register('parent_phone')} dir="ltr" className="ltr text-left" />
        {errors.parent_phone && (
          <p className="mt-1 text-xs font-medium text-danger">{errors.parent_phone.message}</p>
        )}
      </Field>
      <Field label="ملاحظات">
        <Input {...register('notes')} />
        {errors.notes && (
          <p className="mt-1 text-xs font-medium text-danger">{errors.notes.message}</p>
        )}
      </Field>
    </>
  )
}

export default function Students() {
  const { org, canManageStudents, canManageOrg } = useAuth()
  const { lang } = useLang()
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [qInput, setQInput] = useState('')
  const [grade, setGrade] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Student | null>(null)
  const [guardians, setGuardians] = useState<Guardian[]>([])
  const [importResult, setImportResult] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Phase H3: one Hook Form instance for create + edit, validated by
  // the Zod schema (Arabic errors). No per-keystroke page re-renders.
  const form = useForm<StudentFormValues>({
    resolver: zodResolver(studentSchema),
    defaultValues: EMPTY_STUDENT_FORM,
  })
  const { handleSubmit, reset: resetFormValues } = form

  const orgId = org?.organizationId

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
    page,
    per_page: 20,
  })
  const errorMessage = isError
    ? error instanceof Error
      ? error.message
      : 'خطأ غير معروف'
    : null
  // After a write, invalidate instead of re-fetching by hand: the query
  // refetches in the background and the list updates when data arrives.
  const invalidateStudents = useInvalidateStudents()
  const refresh = () => {
    if (orgId) void invalidateStudents(orgId)
  }

  // Phase H3: TanStack Table drives the list — sortable columns, rows
  // rendered from the table model. Sorting applies to the LOADED page
  // (20 rows): the backend list endpoint has no sort parameter, so a
  // server-wide sort is not possible without a backend change.
  const [sorting, setSorting] = useState<SortingState>([])
  // Typed as any-value columns: the four accessors return string and
  // string|null, and the table only needs a uniform column type.
  const columns: LegacyColumnDef<Student, any>[] = useMemo(() => {
    const helper = createColumnHelper<Student>()
    return [
      helper.accessor('full_name', {
        header: 'الاسم',
        cell: (info) => (
          <span className="font-medium text-text">{info.getValue()}</span>
        ),
      }),
      helper.accessor('grade_level', { header: 'الصف' }),
      helper.accessor('phone', {
        header: 'الهاتف',
        enableSorting: false,
        cell: (info) => <span dir="ltr">{info.getValue() ?? '—'}</span>,
      }),
      helper.accessor('parent_phone', {
        header: 'هاتف ولي الأمر',
        enableSorting: false,
        cell: (info) => <span dir="ltr">{info.getValue() ?? '—'}</span>,
      }),
    ]
  }, [])
  const table = useReactTable({
    data: students?.items ?? [],
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const loadGuardians = async (studentId: string) => {
    if (!orgId) return
    try {
      const data = await api<Guardian[]>(
        `/students/${studentId}/guardians${qs({ organization_id: orgId })}`,
      )
      setGuardians(data)
    } catch {
      setGuardians([])
    }
  }

  const openDetail = (s: Student) => {
    setSelected(s)
    resetFormValues({
      full_name: s.full_name,
      // Student.grade_level is a plain string; the form schema narrows
      // it to the known grade enum (the Select only offers those).
      grade_level: s.grade_level as StudentFormValues['grade_level'],
      phone: s.phone ?? '',
      parent_phone: s.parent_phone ?? '',
      notes: s.notes ?? '',
    })
    void loadGuardians(s.id)
  }

  const closeDetail = () => {
    setSelected(null)
    setGuardians([])
  }

  const resetForm = () => {
    resetFormValues(EMPTY_STUDENT_FORM)
    setFormError(null)
  }

  const createStudent = async (values: StudentFormValues) => {
    if (!orgId) return
    setFormError(null)
    try {
      await api<Student>(`/students${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: studentFormToPayload(values),
      })
      resetForm()
      setShowCreate(false)
      refresh()
      toast.success('تمت إضافة الطالب')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const updateStudent = async (values: StudentFormValues) => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      const updated = await api<Student>(
        `/students/${selected.id}${qs({ organization_id: orgId })}`,
        {
          method: 'PATCH',
          body: studentFormToPayload(values),
        },
      )
      setSelected(updated)
      refresh()
      toast.success('تم حفظ التعديلات')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const deleteStudent = async () => {
    if (!orgId || !selected) return
    if (!window.confirm('حذف هذا الطالب (حذف ناعم)؟')) return
    setFormError(null)
    try {
      await api(`/students/${selected.id}${qs({ organization_id: orgId })}`, { method: 'DELETE' })
      closeDetail()
      refresh()
      toast.success('تم حذف الطالب')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const exportCsv = async () => {
    if (!orgId) return
    const res = await fetch(
      `${API_URL}/students/export${qs({ organization_id: orgId })}`,
      { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
    )
    if (!res.ok) {
      setFormError('فشل التصدير')
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'students.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const importFile = async (file: File) => {
    if (!orgId) return
    setImportResult(null)
    setFormError(null)
    const form = new FormData()
    form.append('file', file)
    try {
      const result = await api<{ created: number; student_ids: string[] }>(
        `/students/import${qs({ organization_id: orgId })}`,
        { method: 'POST', formData: form },
      )
      setImportResult(`تم استيراد ${result.created} طالب`)
      refresh()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (!orgId) {
    return <PageHeader title="الطلاب" subtitle="لا توجد منظمة مرتبطة بحسابك بعد." />
  }

  return (
    <div>
      <PageHeader
        title="الطلاب"
        subtitle="بحث وإضافة وتعديل الطلاب"
        actions={
          <>
            <Button variant="secondary" onClick={() => void exportCsv()}>
              <Download className="h-4 w-4" /> تصدير CSV
            </Button>
            {canManageOrg && (
              <>
                <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                  <Upload className="h-4 w-4" /> استيراد Excel/CSV
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void importFile(f)
                    e.target.value = ''
                  }}
                />
              </>
            )}
            {canManageStudents && (
              <Button
                onClick={() => {
                  resetForm()
                  setShowCreate((v) => !v)
                }}
              >
                <Plus className="h-4 w-4" /> إضافة طالب
              </Button>
            )}
          </>
        }
      />

      {importResult && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {importResult}
        </div>
      )}
      {formError && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}

      <Card className="mb-4 p-4">
        <form
          className="flex flex-wrap items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            setQ(qInput)
            setPage(1)
          }}
        >
          <div className="relative min-w-56 flex-1">
            <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="بحث بالاسم…"
              className="ps-9"
            />
          </div>
          <Select value={grade} onChange={(e) => setGrade(e.target.value)} className="w-40">
            <option value="">كل الصفوف</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
          <Button type="submit">بحث</Button>
        </form>
      </Card>

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">إضافة طالب جديد</h2>
          <form onSubmit={handleSubmit(createStudent)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StudentFormFields form={form} />
            <div className="flex items-end gap-2">
              <Button type="submit">حفظ الطالب</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                إلغاء
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Card className="p-4">
          <SkeletonRows rows={5} />
        </Card>
      ) : errorMessage ? (
        <ErrorBox message={errorMessage} onRetry={() => void refetch()} />
      ) : students && students.items.length > 0 ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className="border-b border-border text-start text-muted"
                  >
                    {headerGroup.headers.map((header) => (
                      <th key={header.id} className="px-4 py-3 text-start font-medium">
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex min-h-11 items-center gap-1 font-medium text-muted hover:text-text"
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
                    onClick={() => openDetail(row.original)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 text-muted">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} perPage={20} total={students.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState />
        </Card>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && closeDetail()}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{selected.full_name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit(updateStudent)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StudentFormFields form={form} />
              <div className="flex items-end gap-2">
                {canManageStudents && <Button type="submit">حفظ التعديلات</Button>}
                {canManageOrg && (
                  <Button variant="danger" type="button" onClick={() => void deleteStudent()}>
                    حذف الطالب
                  </Button>
                )}
              </div>
            </form>

            <div className="mt-6 border-t border-border pt-4">
              <h3 className="mb-2 font-semibold text-text">أولياء الأمور المرتبطون</h3>
              {guardians.length > 0 ? (
                <ul className="space-y-1 text-sm text-muted">
                  {guardians.map((g) => (
                    <li key={g.parent_user_id}>
                      {g.parent_full_name ?? g.parent_email ?? g.parent_user_id}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-faint">لا يوجد ولي أمر مرتبط بعد</p>
              )}
              <p className="mt-2 text-xs text-faint">
                تم الإنشاء: {formatDate(selected.created_at, lang)}
              </p>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
