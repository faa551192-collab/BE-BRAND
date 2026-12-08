import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type { Enrollment, Group, Page, Student } from '../lib/types'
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

export default function Groups() {
  const { org, canManageStudents, canManageOrg } = useAuth()
  const [groups, setGroups] = useState<Page<Group> | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Group | null>(null)
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [allStudents, setAllStudents] = useState<Student[]>([])
  const [enrollStudentId, setEnrollStudentId] = useState('')

  const [name, setName] = useState('')
  const [gradeLevel, setGradeLevel] = useState('prep1')
  const [scheduleNote, setScheduleNote] = useState('')

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, page, per_page: 20 })}`,
      )
      setGroups(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, page])

  useEffect(() => {
    void load()
  }, [load])

  const loadEnrollments = useCallback(
    async (groupId: string) => {
      if (!orgId) return
      try {
        const data = await api<Enrollment[]>(
          `/groups/${groupId}/enrollments${qs({ organization_id: orgId })}`,
        )
        setEnrollments(data)
      } catch {
        setEnrollments([])
      }
    },
    [orgId],
  )

  const loadStudentsForEnroll = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      setAllStudents(data.items)
    } catch {
      setAllStudents([])
    }
  }, [orgId])

  const openDetail = (g: Group) => {
    setSelected(g)
    setName(g.name)
    setGradeLevel(g.grade_level)
    setScheduleNote(g.schedule_note ?? '')
    void loadEnrollments(g.id)
    void loadStudentsForEnroll()
  }

  const createGroup = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    setFormError(null)
    try {
      await api<Group>(`/groups${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { name, grade_level: gradeLevel, schedule_note: scheduleNote || null },
      })
      setName('')
      setScheduleNote('')
      setShowCreate(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const updateGroup = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected) return
    setFormError(null)
    try {
      const updated = await api<Group>(
        `/groups/${selected.id}${qs({ organization_id: orgId })}`,
        {
          method: 'PATCH',
          body: { name, grade_level: gradeLevel, schedule_note: scheduleNote || null },
        },
      )
      setSelected(updated)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const deleteGroup = async () => {
    if (!orgId || !selected) return
    if (!window.confirm('حذف هذه المجموعة؟ (يُمنع الحذف إذا كان بها طلاب مسجّلون)')) return
    setFormError(null)
    try {
      await api(`/groups/${selected.id}${qs({ organization_id: orgId })}`, { method: 'DELETE' })
      setSelected(null)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const enroll = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || !enrollStudentId) return
    setFormError(null)
    try {
      await api(`/groups/${selected.id}/enrollments${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { student_id: enrollStudentId },
      })
      setEnrollStudentId('')
      await loadEnrollments(selected.id)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const unenroll = async (studentId: string) => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      await api(
        `/groups/${selected.id}/enrollments/${studentId}${qs({ organization_id: orgId })}`,
        { method: 'DELETE' },
      )
      await loadEnrollments(selected.id)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (!orgId) {
    return <PageHeader title="المجموعات" subtitle="لا توجد منظمة مرتبطة بحسابك بعد." />
  }

  return (
    <div>
      <PageHeader
        title="المجموعات"
        subtitle="إدارة المجموعات والتسجيلات"
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                setName('')
                setScheduleNote('')
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> إضافة مجموعة
            </Button>
          ) : undefined
        }
      />

      {formError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-slate-900">إضافة مجموعة جديدة</h2>
          <form onSubmit={createGroup} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="اسم المجموعة">
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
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
            <Field label="ملاحظة الجدول">
              <Input value={scheduleNote} onChange={(e) => setScheduleNote(e.target.value)} />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit">حفظ المجموعة</Button>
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
      ) : groups && groups.items.length > 0 ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-start text-slate-500">
                  <th className="px-4 py-3 text-start font-medium">المجموعة</th>
                  <th className="px-4 py-3 text-start font-medium">الصف</th>
                  <th className="px-4 py-3 text-start font-medium">الجدول</th>
                  <th className="px-4 py-3 text-start font-medium">عدد الطلاب</th>
                </tr>
              </thead>
              <tbody>
                {groups.items.map((g) => (
                  <tr
                    key={g.id}
                    className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                    onClick={() => openDetail(g)}
                  >
                    <td className="px-4 py-3 font-medium text-slate-800">{g.name}</td>
                    <td className="px-4 py-3 text-slate-600">{g.grade_level}</td>
                    <td className="px-4 py-3 text-slate-600">{g.schedule_note ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{g.student_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} perPage={20} total={groups.total} onPage={setPage} />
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
              <h2 className="text-lg font-bold text-slate-900">{selected.name}</h2>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={updateGroup} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="اسم المجموعة">
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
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
              <Field label="ملاحظة الجدول">
                <Input value={scheduleNote} onChange={(e) => setScheduleNote(e.target.value)} />
              </Field>
              <div className="flex items-end gap-2">
                {canManageStudents && <Button type="submit">حفظ التعديلات</Button>}
                {canManageOrg && (
                  <Button variant="danger" type="button" onClick={() => void deleteGroup()}>
                    حذف المجموعة
                  </Button>
                )}
              </div>
            </form>

            <div className="mt-6 border-t border-slate-100 pt-4">
              <h3 className="mb-2 font-semibold text-slate-900">
                الطلاب المسجّلون ({enrollments.length})
              </h3>
              {enrollments.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {enrollments.map((en) => (
                    <li key={en.student_id} className="flex items-center justify-between py-1">
                      <span className="text-slate-800">
                        {en.full_name} · {en.grade_level}
                      </span>
                      {canManageStudents && (
                        <Button variant="ghost" onClick={() => void unenroll(en.student_id)}>
                          إزالة
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">لا يوجد طلاب مسجّلون بعد</p>
              )}

              {canManageStudents && (
                <form onSubmit={enroll} className="mt-4 flex gap-2">
                  <Select
                    value={enrollStudentId}
                    onChange={(e) => setEnrollStudentId(e.target.value)}
                    className="flex-1"
                  >
                    <option value="">اختر طالبًا للتسجيل…</option>
                    {allStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} · {s.grade_level}
                      </option>
                    ))}
                  </Select>
                  <Button type="submit" disabled={!enrollStudentId}>
                    تسجيل
                  </Button>
                </form>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
