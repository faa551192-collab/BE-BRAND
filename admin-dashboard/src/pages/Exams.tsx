import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type {
  Enrollment,
  Exam,
  ExamResult,
  GradeSummaryRow,
  Group,
  Page,
} from '../lib/types'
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

type Tab = 'list' | 'summary'

export default function Exams() {
  const { org, canManageStudents } = useAuth()
  const [tab, setTab] = useState<Tab>('list')
  const [exams, setExams] = useState<Page<Exam> | null>(null)
  const [page, setPage] = useState(1)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  // Create exam form.
  const [title, setTitle] = useState('')
  const [totalMarks, setTotalMarks] = useState('10')
  const [examDate, setExamDate] = useState('')
  const [examGroupId, setExamGroupId] = useState('')

  // Selected exam → results.
  const [selected, setSelected] = useState<Exam | null>(null)
  const [results, setResults] = useState<Page<ExamResult> | null>(null)
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [marks, setMarks] = useState<Record<string, string>>({})

  // Summary.
  const [summary, setSummary] = useState<Page<GradeSummaryRow> | null>(null)
  const [sumPage, setSumPage] = useState(1)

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

  const loadExams = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Exam>>(
        `/exams${qs({ organization_id: orgId, group_id: groupFilter || undefined, page, per_page: 20 })}`,
      )
      setExams(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, groupFilter, page])

  useEffect(() => {
    void loadGroups()
    void loadExams()
  }, [loadGroups, loadExams])

  const loadSummary = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<GradeSummaryRow>>(
        `/exams/summary${qs({ organization_id: orgId, group_id: groupFilter || undefined, page: sumPage, per_page: 20 })}`,
      )
      setSummary(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }, [orgId, groupFilter, sumPage])

  useEffect(() => {
    if (tab === 'summary') void loadSummary()
  }, [tab, loadSummary])

  const loadResults = useCallback(
    async (exam: Exam) => {
      if (!orgId) return
      try {
        const data = await api<Page<ExamResult>>(
          `/exams/${exam.id}/results${qs({ organization_id: orgId, per_page: 100 })}`,
        )
        setResults(data)
      } catch {
        setResults(null)
      }
      // Enrolled students for bulk entry (org-wide exam → all org students).
      try {
        if (exam.group_id) {
          const data = await api<Enrollment[]>(
            `/groups/${exam.group_id}/enrollments${qs({ organization_id: orgId })}`,
          )
          setEnrollments(data)
        } else {
          const data = await api<Page<{ id: string; full_name: string; grade_level: string }>>(
            `/students${qs({ organization_id: orgId, per_page: 100 })}`,
          )
          setEnrollments(
            data.items.map((s) => ({
              group_id: '',
              student_id: s.id,
              full_name: s.full_name,
              grade_level: s.grade_level,
              enrolled_at: '',
            })),
          )
        }
      } catch {
        setEnrollments([])
      }
    },
    [orgId],
  )

  const openExam = (exam: Exam) => {
    setSelected(exam)
    setMarks({})
    void loadResults(exam)
  }

  const createExam = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    setFormError(null)
    try {
      await api<Exam>(`/exams${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          title,
          total_marks: Number(totalMarks),
          exam_date: examDate || null,
          group_id: examGroupId || null,
        },
      })
      setTitle('')
      setTotalMarks('10')
      setExamDate('')
      setExamGroupId('')
      setShowCreate(false)
      await loadExams()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const submitResults = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected) return
    setFormError(null)
    setSuccess(null)
    const resultsBody = enrollments
      .filter((en) => marks[en.student_id] !== undefined && marks[en.student_id] !== '')
      .map((en) => ({ student_id: en.student_id, marks: Number(marks[en.student_id]) }))
    if (resultsBody.length === 0) {
      setFormError('أدخل درجة واحدة على الأقل')
      return
    }
    try {
      await api(`/exams/${selected.id}/results${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { results: resultsBody },
      })
      setSuccess(`تم تسجيل ${resultsBody.length} نتيجة`)
      setMarks({})
      await loadResults(selected)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const correctResult = async (studentId: string, newMarks: string) => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      await api(`/exams/${selected.id}/results/${studentId}${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
        body: { marks: Number(newMarks) },
      })
      await loadResults(selected)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (!orgId) {
    return <PageHeader title="الامتحانات والدرجات" subtitle="لا توجد منظمة مرتبطة بحسابك بعد." />
  }

  return (
    <div>
      <PageHeader
        title="الامتحانات والدرجات"
        subtitle="إنشاء الامتحانات وإدخال الدرجات ومتابعة الملخص"
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                setTitle('')
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> إضافة امتحان
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex gap-2">
        <Button variant={tab === 'list' ? 'primary' : 'secondary'} onClick={() => setTab('list')}>
          الامتحانات
        </Button>
        <Button variant={tab === 'summary' ? 'primary' : 'secondary'} onClick={() => setTab('summary')}>
          ملخص الدرجات
        </Button>
      </div>

      <Card className="mb-4 p-4">
        <Field label="تصفية بالمجموعة">
          <Select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} className="w-64">
            <option value="">كل المجموعات (+ العامة)</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.grade_level}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      {formError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {success}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-slate-900">إضافة امتحان جديد</h2>
          <form onSubmit={createExam} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="عنوان الامتحان">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </Field>
            <Field label="الدرجة الكلية">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={totalMarks}
                onChange={(e) => setTotalMarks(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label="تاريخ الامتحان">
              <Input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label="المجموعة (فارغ = عام على المنظمة)">
              <Select value={examGroupId} onChange={(e) => setExamGroupId(e.target.value)}>
                <option value="">امتحان عام</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {g.grade_level}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit">حفظ الامتحان</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                إلغاء
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'list' && (
        <>
          {loading ? (
            <Spinner />
          ) : error ? (
            <ErrorBox message={error} onRetry={() => void loadExams()} />
          ) : exams && exams.items.length > 0 ? (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الامتحان</th>
                      <th className="px-4 py-3 text-start font-medium">المجموعة</th>
                      <th className="px-4 py-3 text-start font-medium">الدرجة الكلية</th>
                      <th className="px-4 py-3 text-start font-medium">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exams.items.map((ex) => (
                      <tr
                        key={ex.id}
                        className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                        onClick={() => openExam(ex)}
                      >
                        <td className="px-4 py-3 font-medium text-slate-800">{ex.title}</td>
                        <td className="px-4 py-3 text-slate-600">{ex.group_name ?? 'عام'}</td>
                        <td className="px-4 py-3 text-slate-600">{ex.total_marks}</td>
                        <td className="px-4 py-3 ltr text-left" dir="ltr">
                          {ex.exam_date ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} perPage={20} total={exams.total} onPage={setPage} />
            </Card>
          ) : (
            <Card>
              <EmptyState />
            </Card>
          )}
        </>
      )}

      {tab === 'summary' && (
        <Card>
          {summary && summary.items.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">عدد الامتحانات</th>
                      <th className="px-4 py-3 text-start font-medium">المحصّل</th>
                      <th className="px-4 py-3 text-start font-medium">الكلي</th>
                      <th className="px-4 py-3 text-start font-medium">متوسط النسبة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.items.map((row) => (
                      <tr key={row.student_id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">{row.full_name}</td>
                        <td className="px-4 py-3 text-slate-600">{row.exams_taken}</td>
                        <td className="px-4 py-3 text-slate-600">{row.total_obtained}</td>
                        <td className="px-4 py-3 text-slate-600">{row.total_marks}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.average_percentage === null
                            ? '—'
                            : `${row.average_percentage.toFixed(1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={sumPage} perPage={20} total={summary.total} onPage={setSumPage} />
            </>
          ) : (
            <EmptyState />
          )}
        </Card>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
          <Card className="mt-10 w-full max-w-3xl p-6">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{selected.title}</h2>
                <p className="text-sm text-slate-500">
                  الدرجة الكلية: {selected.total_marks} · {selected.group_name ?? 'امتحان عام'}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <h3 className="mb-2 font-semibold text-slate-900">النتائج المسجّلة</h3>
            {results && results.items.length > 0 ? (
              <div className="mb-6 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-3 py-2 text-start font-medium">الطالب</th>
                      <th className="px-3 py-2 text-start font-medium">الدرجة</th>
                      <th className="px-3 py-2 text-start font-medium">النسبة</th>
                      <th className="px-3 py-2 text-start font-medium">تصحيح</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.items.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {r.student_name ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {r.marks} / {r.total_marks}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {r.percentage === null ? '—' : `${r.percentage.toFixed(1)}%`}
                        </td>
                        <td className="px-3 py-2">
                          {canManageStudents && (
                            <button
                              className="text-sm font-medium text-indigo-600 hover:underline"
                              onClick={() => {
                                const next = window.prompt(
                                  `تصحيح درجة ${r.student_name ?? ''} (الكلية ${r.total_marks}):`,
                                  String(r.marks),
                                )
                                if (next !== null && next !== '') void correctResult(r.student_id, next)
                              }}
                            >
                              تصحيح
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mb-6 text-sm text-slate-400">لا توجد نتائج مسجّلة بعد</p>
            )}

            {canManageStudents && enrollments.length > 0 && (
              <form onSubmit={submitResults}>
                <h3 className="mb-2 font-semibold text-slate-900">إدخال درجات جماعي</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {enrollments.map((en) => (
                    <label key={en.student_id} className="flex items-center gap-2 text-sm">
                      <span className="w-40 truncate font-medium text-slate-800">
                        {en.full_name}
                      </span>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        max={selected.total_marks}
                        value={marks[en.student_id] ?? ''}
                        onChange={(e) =>
                          setMarks((m) => ({ ...m, [en.student_id]: e.target.value }))
                        }
                        placeholder={`من ${selected.total_marks}`}
                        dir="ltr"
                        className="ltr w-28 text-left"
                      />
                    </label>
                  ))}
                </div>
                <Button type="submit" className="mt-4">
                  حفظ الدرجات
                </Button>
              </form>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
