import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Download, Plus, Search, Upload, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, getAccessToken, qs, API_URL } from '../lib/api'
import type { Guardian, Page, Student } from '../lib/types'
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

const GRADES = ['1', '2', '3', '4', '5', '6', 'prep1', 'prep2', 'prep3', 'sec1', 'sec2', 'sec3']

export default function Students() {
  const { org, canManageStudents, canManageOrg } = useAuth()
  const [students, setStudents] = useState<Page<Student> | null>(null)
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [qInput, setQInput] = useState('')
  const [grade, setGrade] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Student | null>(null)
  const [guardians, setGuardians] = useState<Guardian[]>([])
  const [importResult, setImportResult] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Create/edit form state.
  const [fullName, setFullName] = useState('')
  const [gradeLevel, setGradeLevel] = useState('prep1')
  const [phone, setPhone] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [notes, setNotes] = useState('')

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, q: q || undefined, grade_level: grade || undefined, page, per_page: 20 })}`,
      )
      setStudents(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, q, grade, page])

  useEffect(() => {
    void load()
  }, [load])

  const loadGuardians = useCallback(
    async (studentId: string) => {
      if (!orgId) return
      try {
        const data = await api<Guardian[]>(
          `/students/${studentId}/guardians${qs({ organization_id: orgId })}`,
        )
        setGuardians(data)
      } catch {
        setGuardians([])
      }
    },
    [orgId],
  )

  const openDetail = (s: Student) => {
    setSelected(s)
    setFullName(s.full_name)
    setGradeLevel(s.grade_level)
    setPhone(s.phone ?? '')
    setParentPhone(s.parent_phone ?? '')
    setNotes(s.notes ?? '')
    void loadGuardians(s.id)
  }

  const closeDetail = () => {
    setSelected(null)
    setGuardians([])
  }

  const resetForm = () => {
    setFullName('')
    setGradeLevel('prep1')
    setPhone('')
    setParentPhone('')
    setNotes('')
    setFormError(null)
  }

  const createStudent = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    setFormError(null)
    try {
      await api<Student>(`/students${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          full_name: fullName,
          grade_level: gradeLevel,
          phone: phone || null,
          parent_phone: parentPhone || null,
          notes: notes || null,
        },
      })
      resetForm()
      setShowCreate(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const updateStudent = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected) return
    setFormError(null)
    try {
      const updated = await api<Student>(
        `/students/${selected.id}${qs({ organization_id: orgId })}`,
        {
          method: 'PATCH',
          body: {
            full_name: fullName,
            grade_level: gradeLevel,
            phone: phone || null,
            parent_phone: parentPhone || null,
            notes: notes || null,
          },
        },
      )
      setSelected(updated)
      await load()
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
      await load()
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
      await load()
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
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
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
            <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
          <h2 className="mb-4 font-bold text-slate-900">إضافة طالب جديد</h2>
          <form onSubmit={createStudent} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="الاسم الكامل">
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </Field>
            <Field label="الصف الدراسي">
              <Select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="هاتف الطالب">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" className="ltr text-left" />
            </Field>
            <Field label="هاتف ولي الأمر">
              <Input value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} dir="ltr" className="ltr text-left" />
            </Field>
            <Field label="ملاحظات">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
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
        <Spinner />
      ) : error ? (
        <ErrorBox message={error} onRetry={() => void load()} />
      ) : students && students.items.length > 0 ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-start text-slate-500">
                  <th className="px-4 py-3 text-start font-medium">الاسم</th>
                  <th className="px-4 py-3 text-start font-medium">الصف</th>
                  <th className="px-4 py-3 text-start font-medium">الهاتف</th>
                  <th className="px-4 py-3 text-start font-medium">هاتف ولي الأمر</th>
                </tr>
              </thead>
              <tbody>
                {students.items.map((s) => (
                  <tr
                    key={s.id}
                    className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                    onClick={() => openDetail(s)}
                  >
                    <td className="px-4 py-3 font-medium text-slate-800">{s.full_name}</td>
                    <td className="px-4 py-3 text-slate-600">{s.grade_level}</td>
                    <td className="px-4 py-3 ltr text-left" dir="ltr">
                      {s.phone ?? '—'}
                    </td>
                    <td className="px-4 py-3 ltr text-left" dir="ltr">
                      {s.parent_phone ?? '—'}
                    </td>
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
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
          <Card className="mt-10 w-full max-w-2xl p-6">
            <div className="mb-4 flex items-start justify-between">
              <h2 className="text-lg font-bold text-slate-900">{selected.full_name}</h2>
              <button onClick={closeDetail} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="إغلاق">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={updateStudent} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="الاسم الكامل">
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </Field>
              <Field label="الصف الدراسي">
                <Select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="هاتف الطالب">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" className="ltr text-left" />
              </Field>
              <Field label="هاتف ولي الأمر">
                <Input value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} dir="ltr" className="ltr text-left" />
              </Field>
              <Field label="ملاحظات">
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <div className="flex items-end gap-2">
                {canManageStudents && <Button type="submit">حفظ التعديلات</Button>}
                {canManageOrg && (
                  <Button variant="danger" type="button" onClick={() => void deleteStudent()}>
                    حذف الطالب
                  </Button>
                )}
              </div>
            </form>

            <div className="mt-6 border-t border-slate-100 pt-4">
              <h3 className="mb-2 font-semibold text-slate-900">أولياء الأمور المرتبطون</h3>
              {guardians.length > 0 ? (
                <ul className="space-y-1 text-sm text-slate-600">
                  {guardians.map((g) => (
                    <li key={g.parent_user_id}>
                      {g.parent_full_name ?? g.parent_email ?? g.parent_user_id}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">لا يوجد ولي أمر مرتبط بعد</p>
              )}
              <p className="mt-2 text-xs text-slate-400">
                تم الإنشاء: {new Date(selected.created_at).toLocaleDateString('ar-EG')}
              </p>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
