import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type {
  AttendanceRecord,
  AttendanceStatus,
  Enrollment,
  Group,
  Page,
  AttendanceSummaryRow,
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

type Tab = 'record' | 'list' | 'summary'

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'حاضر',
  absent: 'غائب',
  late: 'متأخر',
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function Attendance() {
  const { org, canManageStudents } = useAuth()
  const [searchParams] = useSearchParams()
  // Phase 11: the teacher home deep-links here with ?group_id= so the right
  // group is preselected instead of defaulting to the first one.
  const requestedGroupId = searchParams.get('group_id') ?? ''
  const [tab, setTab] = useState<Tab>('record')
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [sessionDate, setSessionDate] = useState(todayIso())
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [records, setRecords] = useState<Page<AttendanceRecord> | null>(null)
  const [recPage, setRecPage] = useState(1)
  const [summary, setSummary] = useState<Page<AttendanceSummaryRow> | null>(null)
  const [sumPage, setSumPage] = useState(1)

  const orgId = org?.organizationId

  const loadGroups = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      setGroups(data.items)
      // Prefer the deep-linked group when it is one of the loaded groups
      // (for a teacher the backend already returns only their own groups).
      const requested = data.items.find((g) => g.id === requestedGroupId)
      if (requested) setGroupId(requested.id)
      else if (data.items.length > 0 && !groupId) setGroupId(data.items[0].id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, groupId, requestedGroupId])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  const loadEnrollments = useCallback(async () => {
    if (!orgId || !groupId) return
    try {
      const data = await api<Enrollment[]>(
        `/groups/${groupId}/enrollments${qs({ organization_id: orgId })}`,
      )
      setEnrollments(data)
      const initial: Record<string, AttendanceStatus> = {}
      for (const en of data) initial[en.student_id] = 'present'
      setMarks(initial)
    } catch {
      setEnrollments([])
    }
  }, [orgId, groupId])

  useEffect(() => {
    if (tab === 'record') void loadEnrollments()
  }, [tab, loadEnrollments])

  const loadRecords = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<AttendanceRecord>>(
        `/attendance${qs({ organization_id: orgId, group_id: groupId || undefined, page: recPage, per_page: 20 })}`,
      )
      setRecords(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }, [orgId, groupId, recPage])

  const loadSummary = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<AttendanceSummaryRow>>(
        `/attendance/summary${qs({ organization_id: orgId, group_id: groupId || undefined, page: sumPage, per_page: 20 })}`,
      )
      setSummary(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }, [orgId, groupId, sumPage])

  useEffect(() => {
    if (tab === 'list') void loadRecords()
    if (tab === 'summary') void loadSummary()
  }, [tab, loadRecords, loadSummary])

  const submitSession = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !groupId) return
    setFormError(null)
    setSuccess(null)
    const recordsBody = enrollments.map((en) => ({
      student_id: en.student_id,
      status: marks[en.student_id] ?? 'present',
    }))
    try {
      await api<AttendanceRecord[]>(`/attendance${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { group_id: groupId, session_date: sessionDate, records: recordsBody },
      })
      setSuccess(`تم تسجيل حضور ${recordsBody.length} طالب`)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (!orgId) {
    return <PageHeader title="الحضور" subtitle="لا توجد منظمة مرتبطة بحسابك بعد." />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />

  const tabs: { id: Tab; label: string }[] = [
    { id: 'record', label: 'تسجيل جلسة' },
    { id: 'list', label: 'السجلات' },
    { id: 'summary', label: 'الملخص' },
  ]

  return (
    <div>
      <PageHeader title="الحضور" subtitle="تسجيل حضور الجلسات ومتابعة الغياب" />

      <div className="mb-4 flex gap-2">
        {tabs.map((t) => (
          <Button
            key={t.id}
            variant={tab === t.id ? 'primary' : 'secondary'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="المجموعة">
            <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} className="w-56">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.grade_level}
                </option>
              ))}
            </Select>
          </Field>
          {tab === 'record' && (
            <Field label="تاريخ الجلسة">
              <Input
                type="date"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
          )}
        </div>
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

      {tab === 'record' && (
        <Card>
          {enrollments.length === 0 ? (
            <EmptyState message="لا يوجد طلاب مسجّلون في هذه المجموعة بعد" />
          ) : (
            <form onSubmit={submitSession}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">الصف</th>
                      <th className="px-4 py-3 text-start font-medium">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrollments.map((en) => (
                      <tr key={en.student_id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">{en.full_name}</td>
                        <td className="px-4 py-3 text-slate-600">{en.grade_level}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1">
                            {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() =>
                                  setMarks((m) => ({ ...m, [en.student_id]: s }))
                                }
                                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                                  marks[en.student_id] === s
                                    ? s === 'present'
                                      ? 'bg-green-600 text-white'
                                      : s === 'absent'
                                        ? 'bg-red-600 text-white'
                                        : 'bg-amber-500 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {STATUS_LABELS[s]}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {canManageStudents && (
                <div className="p-4">
                  <Button type="submit">حفظ حضور الجلسة</Button>
                </div>
              )}
            </form>
          )}
        </Card>
      )}

      {tab === 'list' && (
        <Card>
          {records && records.items.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">المجموعة</th>
                      <th className="px-4 py-3 text-start font-medium">التاريخ</th>
                      <th className="px-4 py-3 text-start font-medium">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.items.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {r.student_name ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{r.group_name ?? '—'}</td>
                        <td className="px-4 py-3 ltr text-left" dir="ltr">
                          {r.session_date}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{STATUS_LABELS[r.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={recPage} perPage={20} total={records.total} onPage={setRecPage} />
            </>
          ) : (
            <EmptyState />
          )}
        </Card>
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
                      <th className="px-4 py-3 text-start font-medium">حاضر</th>
                      <th className="px-4 py-3 text-start font-medium">غائب</th>
                      <th className="px-4 py-3 text-start font-medium">متأخر</th>
                      <th className="px-4 py-3 text-start font-medium">الإجمالي</th>
                      <th className="px-4 py-3 text-start font-medium">النسبة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.items.map((row) => (
                      <tr key={row.student_id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">{row.full_name}</td>
                        <td className="px-4 py-3 text-slate-600">{row.present}</td>
                        <td className="px-4 py-3 text-slate-600">{row.absent}</td>
                        <td className="px-4 py-3 text-slate-600">{row.late}</td>
                        <td className="px-4 py-3 text-slate-600">{row.total}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.rate === null ? '—' : `${Math.round(row.rate * 100)}%`}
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
    </div>
  )
}
