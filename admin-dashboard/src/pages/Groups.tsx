import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Copy, Plus, Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import PrintSheetDialog from '../components/PrintSheetDialog'
import QrCardsPrintDialog from '../components/QrCardsPrintDialog'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { fmt, useLang } from '../lib/i18n'
import { useBranches } from '../lib/queries'
import { duplicateGroup } from '../lib/teacherHub'
import type { Branch, Enrollment, Group, Page, Student } from '../lib/types'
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
  const { t } = useLang()
  const [groups, setGroups] = useState<Page<Group> | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Group | null>(null)
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [printGroup, setPrintGroup] = useState<Group | null>(null)
  const [printQrGroup, setPrintQrGroup] = useState<Group | null>(null)
  const [allStudents, setAllStudents] = useState<Student[]>([])
  const [enrollStudentId, setEnrollStudentId] = useState('')

  const [name, setName] = useState('')
  const [gradeLevel, setGradeLevel] = useState('prep1')
  const [scheduleNote, setScheduleNote] = useState('')
  // Phase 17 Step 2: '' = the org's default branch (create) / all
  // branches (filter). Edit keeps the group's current branch.
  const [branchId, setBranchId] = useState('')
  const [editBranchId, setEditBranchId] = useState('')
  const [filterBranch, setFilterBranch] = useState('')

  const orgId = org?.organizationId
  const { data: branches } = useBranches(orgId)
  const activeBranches: Branch[] = (branches?.items ?? []).filter((b) => b.is_active)

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, branch_id: filterBranch || undefined, page, per_page: 20 })}`,
      )
      setGroups(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, page, filterBranch])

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
    setEditBranchId(g.branch_id)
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
        body: {
          name,
          grade_level: gradeLevel,
          schedule_note: scheduleNote || null,
          branch_id: branchId || null,
        },
      })
      setName('')
      setScheduleNote('')
      setBranchId('')
      setShowCreate(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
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
          body: {
            name,
            grade_level: gradeLevel,
            schedule_note: scheduleNote || null,
            branch_id: editBranchId || null,
          },
        },
      )
      setSelected(updated)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const deleteGroup = async () => {
    if (!orgId || !selected) return
    if (!window.confirm(t.deleteGroupConfirm)) return
    setFormError(null)
    try {
      await api(`/groups/${selected.id}${qs({ organization_id: orgId })}`, { method: 'DELETE' })
      setSelected(null)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  // Phase 18: copy a group for the next term (same grade/schedule,
  // no enrollments) and print its attendance/grades sheet.
  const onDuplicateGroup = async () => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      await duplicateGroup(orgId, selected.id)
      toast.success(t.groupDuplicated)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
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
      setFormError(err instanceof Error ? err.message : t.unknownError)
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
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.groups} subtitle={t.noOrgShort} />
  }

  return (
    <div>
      <PageHeader
        title={t.groups}
        subtitle={t.groupsSubtitle}
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                setName('')
                setScheduleNote('')
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> {t.addGroup}
            </Button>
          ) : undefined
        }
      />

      {formError && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addGroupTitle}</h2>
          <form onSubmit={createGroup} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label={t.groupName}>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label={t.gradeLevelLabel}>
              <Select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.scheduleNote}>
              <Input value={scheduleNote} onChange={(e) => setScheduleNote(e.target.value)} />
            </Field>
            <Field label={t.branchLabel}>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">{t.defaultBranch}</option>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit">{t.saveGroup}</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-muted" htmlFor="group-branch-filter">
            {t.branchColon}
          </label>
          <Select
            id="group-branch-filter"
            value={filterBranch}
            onChange={(e) => {
              setFilterBranch(e.target.value)
              setPage(1)
            }}
            className="w-52"
          >
            <option value="">{t.allBranches}</option>
            {(branches?.items ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorBox message={error} onRetry={() => void load()} />
      ) : groups && groups.items.length > 0 ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.gradeCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.branchLabel}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.tableSchedule}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.tableStudentCount}</th>
                </tr>
              </thead>
              <tbody>
                {groups.items.map((g) => (
                  <tr
                    key={g.id}
                    className="cursor-pointer border-b border-border hover:bg-surface-muted"
                    onClick={() => openDetail(g)}
                  >
                    <td className="px-4 py-3 font-medium text-text">{g.name}</td>
                    <td className="px-4 py-3 text-muted">{g.grade_level}</td>
                    <td className="px-4 py-3 text-muted">
                      {(branches?.items ?? []).find((b) => b.id === g.branch_id)?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-muted">{g.schedule_note ?? '—'}</td>
                    <td className="px-4 py-3 text-muted">{g.student_count}</td>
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
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{selected.name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={updateGroup} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={t.groupName}>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field label={t.gradeLevelLabel}>
                <Select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.scheduleNote}>
                <Input value={scheduleNote} onChange={(e) => setScheduleNote(e.target.value)} />
              </Field>
              <Field label={t.branchLabel}>
                <Select value={editBranchId} onChange={(e) => setEditBranchId(e.target.value)}>
                  {(branches?.items ?? []).map((b) => (
                    <option
                      key={b.id}
                      value={b.id}
                      disabled={!b.is_active && b.id !== editBranchId}
                    >
                      {b.name}
                      {!b.is_active ? t.inactiveSuffix : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end gap-2">
                {canManageStudents && <Button type="submit">{t.saveChanges}</Button>}
                {canManageStudents && (
                  <Button variant="secondary" type="button" onClick={() => void onDuplicateGroup()}>
                    <Copy className="h-4 w-4" /> {t.duplicateGroupBtn}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setPrintGroup(selected)}
                >
                  <Printer className="h-4 w-4" /> {t.printSheetBtn}
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setPrintQrGroup(selected)}
                >
                  <Printer className="h-4 w-4" /> {t.printAllQrCards}
                </Button>
                {canManageOrg && (
                  <Button variant="danger" type="button" onClick={() => void deleteGroup()}>
                    {t.deleteGroup}
                  </Button>
                )}
              </div>
            </form>

            <div className="mt-6 border-t border-border pt-4">
              <h3 className="mb-2 font-semibold text-text">
                {fmt(t.enrolledStudents, { count: enrollments.length })}
              </h3>
              {enrollments.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {enrollments.map((en) => (
                    <li key={en.student_id} className="flex items-center justify-between py-1">
                      <span className="text-text">
                        {en.full_name} · {en.grade_level}
                      </span>
                      {canManageStudents && (
                        <Button variant="ghost" onClick={() => void unenroll(en.student_id)}>
                          {t.remove}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-faint">{t.noEnrolledStudents}</p>
              )}

              {canManageStudents && (
                <form onSubmit={enroll} className="mt-4 flex gap-2">
                  <Select
                    value={enrollStudentId}
                    onChange={(e) => setEnrollStudentId(e.target.value)}
                    className="flex-1"
                  >
                    <option value="">{t.pickStudentToEnroll}</option>
                    {allStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} · {s.grade_level}
                      </option>
                    ))}
                  </Select>
                  <Button type="submit" disabled={!enrollStudentId}>
                    {t.enroll}
                  </Button>
                </form>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {printGroup && orgId && (
        <PrintSheetDialog
          orgId={orgId}
          groupId={printGroup.id}
          groupName={printGroup.name}
          onClose={() => setPrintGroup(null)}
        />
      )}
      {printQrGroup && orgId && (
        <QrCardsPrintDialog
          orgId={orgId}
          groupId={printQrGroup.id}
          groupName={printQrGroup.name}
          onClose={() => setPrintQrGroup(null)}
        />
      )}
    </div>
  )
}
