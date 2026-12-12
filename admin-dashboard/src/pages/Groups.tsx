import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Copy, Plus, Printer, X } from 'lucide-react'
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
import { apiErrorLabel, fmt, useLang, type Strings, gradeLabel } from '../lib/i18n'
import { useBranches } from '../lib/queries'
import { duplicateGroup } from '../lib/teacherHub'
import { formatSchedules, isGroupFull } from '../lib/phase20a'
import { formatEgp } from '../lib/types'
import type {
  Branch,
  Enrollment,
  Group,
  GroupSchedule,
  GroupSummary,
  Page,
  Student,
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
import { GroupDeleteDialog } from '../components/Retention'

const GRADES = ['1', '2', '3', '4', '5', '6', 'prep1', 'prep2', 'prep3', 'sec1', 'sec2', 'sec3']

/** Phase 20A: the real weekly schedule editor (day + start/end per
 *  row). The group's schedule lives in group_schedules (Phase 18);
 *  this editor is the UI for it — add/edit/remove rows, saved with
 *  the group form (PATCH sends the whole `schedules` array). */
function ScheduleEditor({
  t,
  value,
  onChange,
}: {
  t: Strings
  value: GroupSchedule[]
  onChange: (next: GroupSchedule[]) => void
}) {
  const weekdayNames = [
    t.weekday0,
    t.weekday1,
    t.weekday2,
    t.weekday3,
    t.weekday4,
    t.weekday5,
    t.weekday6,
  ]
  return (
    <div className="sm:col-span-3">
      <span className="mb-1 block text-sm font-medium text-text">
        {t.scheduleEditorTitle}
      </span>
      {value.length === 0 && (
        <p className="mb-2 text-sm text-faint">{t.noScheduleYet}</p>
      )}
      <div className="space-y-2">
        {value.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select
              value={String(row.weekday)}
              onChange={(e) => {
                const next = [...value]
                next[i] = { ...next[i], weekday: Number(e.target.value) }
                onChange(next)
              }}
              className="w-32"
              aria-label={t.weekdayLabel}
            >
              {weekdayNames.map((name, d) => (
                <option key={d} value={d}>
                  {name}
                </option>
              ))}
            </Select>
            <Input
              type="time"
              value={row.start_time}
              onChange={(e) => {
                const next = [...value]
                next[i] = { ...next[i], start_time: e.target.value }
                onChange(next)
              }}
              className="w-28"
              aria-label={t.startTimeLabel}
              dir="ltr"
            />
            <Input
              type="time"
              value={row.end_time ?? ''}
              onChange={(e) => {
                const next = [...value]
                next[i] = { ...next[i], end_time: e.target.value || null }
                onChange(next)
              }}
              className="w-28"
              aria-label={t.endTimeLabel}
              dir="ltr"
            />
            <Button
              variant="ghost"
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              aria-label={t.remove}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
      <Button
        variant="secondary"
        type="button"
        className="mt-2"
        onClick={() =>
          onChange([...value, { weekday: 6, start_time: '16:00', end_time: null }])
        }
      >
        <Plus className="h-4 w-4" /> {t.addScheduleRow}
      </Button>
    </div>
  )
}

export default function Groups() {
  const { org, canManageStudents, canManageOrg, canSeeFinance, isOwner } = useAuth()
  const { t, lang } = useLang()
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
  // Phase 20A: group summary (attendance, grades, money) + bulk add.
  const [summary, setSummary] = useState<GroupSummary | null>(null)
  const [bulkIds, setBulkIds] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [name, setName] = useState('')
  const [gradeLevel, setGradeLevel] = useState('prep1')
  const [scheduleNote, setScheduleNote] = useState('')
  // Phase 20A: price (EGP, '' = org grade price) + capacity
  // ('' = unlimited) + the real weekly schedule.
  const [priceEgp, setPriceEgp] = useState('')
  const [capacity, setCapacity] = useState('')
  const [schedules, setSchedules] = useState<GroupSchedule[]>([])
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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
    setPriceEgp(g.price_piasters != null ? String(g.price_piasters / 100) : '')
    setCapacity(g.capacity != null ? String(g.capacity) : '')
    setSchedules(g.schedules ?? [])
    setSummary(null)
    setBulkIds(new Set())
    void loadEnrollments(g.id)
    void loadStudentsForEnroll()
    void loadSummary(g.id)
  }

  const loadSummary = useCallback(
    async (groupId: string) => {
      if (!orgId) return
      try {
        const data = await api<GroupSummary>(
          `/groups/${groupId}/summary${qs({ organization_id: orgId })}`,
        )
        setSummary(data)
      } catch {
        setSummary(null)
      }
    },
    [orgId],
  )

  const createGroup = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    if (busy) return
    setBusy(true)
    setFormError(null)
    try {
      await api<Group>(`/groups${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          name,
          grade_level: gradeLevel,
          schedule_note: scheduleNote || null,
          branch_id: branchId || null,
          schedules,
          price_piasters: priceEgp ? Math.round(Number(priceEgp) * 100) : null,
          capacity: capacity ? Number(capacity) : null,
        },
      })
      setName('')
      setScheduleNote('')
      setBranchId('')
      setPriceEgp('')
      setCapacity('')
      setSchedules([])
      setShowCreate(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const updateGroup = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected) return
    if (busy) return
    setBusy(true)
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
            schedules,
            // 0 clears the override/capacity (back to org grade
            // price / unlimited); null means no change — so an
            // empty field sends 0 only when the group had one set.
            price_piasters:
              priceEgp === ''
                ? selected.price_piasters != null
                  ? 0
                  : null
                : Math.round(Number(priceEgp) * 100),
            capacity:
              capacity === ''
                ? selected.capacity != null
                  ? 0
                  : null
                : Number(capacity),
          },
        },
      )
      setSelected(updated)
      setSummary(null)
      void loadSummary(updated.id)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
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
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const enroll = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || !enrollStudentId) return
    if (busy) return
    setBusy(true)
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
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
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
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // Phase 20A: add many students at once. Partial success is
  // normal — the response says who was skipped and why (already
  // enrolled, group full, ...).
  const bulkEnroll = async () => {
    if (!orgId || !selected || bulkIds.size === 0) return
    setBulkBusy(true)
    setFormError(null)
    try {
      const result = await api<{
        added: string[]
        skipped: { student_id: string; reason: string }[]
      }>(
        `/groups/${selected.id}/enrollments/bulk${qs({ organization_id: orgId })}`,
        {
          method: 'POST',
          body: { student_ids: [...bulkIds] },
        },
      )
      setBulkIds(new Set())
      toast.success(fmt(t.bulkAddedCount, { count: result.added.length }))
      if (result.skipped.length > 0) {
        toast.info(fmt(t.bulkSkippedSome, { count: result.skipped.length }))
      }
      await loadEnrollments(selected.id)
      await load()
      void loadSummary(selected.id)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBulkBusy(false)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.groups} subtitle={t.noOrgShort} />
  }

  return (
    <div>
      {selected && orgId && (
        <GroupDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          orgId={orgId}
          groupId={selected.id}
          groupName={selected.name}
          onDeleted={async () => { setSelected(null); await load() }}
        />
      )}
      <PageHeader
        title={t.groups}
        subtitle={t.groupsSubtitle}
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                setName('')
                setScheduleNote('')
                setPriceEgp('')
                setCapacity('')
                setSchedules([])
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> {t.addGroup}
            </Button>
          ) : undefined
        }
      />

      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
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
                    {gradeLabel(t, g)}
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
                    {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.groupPrice}>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={priceEgp}
                onChange={(e) => setPriceEgp(e.target.value)}
                placeholder={t.groupPriceHint}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.groupCapacity}>
              <Input
                type="number"
                min="1"
                step="1"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                placeholder={t.groupCapacityHint}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <ScheduleEditor t={t} value={schedules} onChange={setSchedules} />
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={busy}>{t.saveGroup}</Button>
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
                  <th className="px-4 py-3 text-start font-medium">{t.tablePrice}</th>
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
                    <td className="px-4 py-3 text-muted">{gradeLabel(t, g.grade_level)}</td>
                    <td className="px-4 py-3 text-muted">
                      {(() => { const n = (branches?.items ?? []).find((b) => b.id === g.branch_id)?.name; return !n ? '—' : n === 'Main' || n === 'Main branch' ? t.mainBranch : n })()}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {formatSchedules(g.schedules, [
                        t.weekday0,
                        t.weekday1,
                        t.weekday2,
                        t.weekday3,
                        t.weekday4,
                        t.weekday5,
                        t.weekday6,
                      ]) ?? g.schedule_note ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {g.effective_price_piasters != null
                        ? <bdi>{formatEgp(g.effective_price_piasters, lang)}</bdi>
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {g.capacity != null ? `${g.student_count}/${g.capacity}` : g.student_count}
                      {isGroupFull(g) && (
                        <span className="ms-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                          {t.groupFull}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} perPage={20} total={groups.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState
            message={filterBranch ? t.empty : t.noGroupsStat}
            action={canManageStudents && !filterBranch ? <Button onClick={() => setShowCreate(true)}>{t.addGroup}</Button> : undefined}
          />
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
                      {gradeLabel(t, g)}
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
                      {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                      {!b.is_active ? t.inactiveSuffix : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.groupPrice}>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={priceEgp}
                  onChange={(e) => setPriceEgp(e.target.value)}
                  placeholder={t.groupPriceHint}
                  dir="ltr"
                  className="ltr text-left"
                />
              </Field>
              <Field label={t.groupCapacity}>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  placeholder={t.groupCapacityHint}
                  dir="ltr"
                  className="ltr text-left"
                />
              </Field>
              <ScheduleEditor t={t} value={schedules} onChange={setSchedules} />
              <div className="flex items-end gap-2">
                {canManageStudents && <Button type="submit" disabled={busy}>{t.saveChanges}</Button>}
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
                {isOwner ? (
                  <Button variant="danger" type="button" onClick={() => setConfirmDelete(true)}>
                    {t.deleteGroup}
                  </Button>
                ) : canManageOrg ? (
                  <span className="text-sm text-muted">{t.deleteGroupOwnerOnly}</span>
                ) : null}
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
                        {en.full_name} · {gradeLabel(t, en.grade_level)}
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
                <>
                  <form onSubmit={enroll} className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <Select
                      value={enrollStudentId}
                      onChange={(e) => setEnrollStudentId(e.target.value)}
                      className="flex-1"
                    >
                      <option value="">{t.pickStudentToEnroll}</option>
                      {allStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} · {gradeLabel(t, s.grade_level)}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="submit"
                      disabled={busy || !enrollStudentId || (selected.capacity != null && enrollments.length >= selected.capacity)}
                      title={
                        selected.capacity != null && enrollments.length >= selected.capacity
                          ? t.enrollDisabledFull
                          : undefined
                      }
                    >
                      {t.enroll}
                    </Button>
                  </form>

                  {/* Phase 20A: bulk add — tick several students, add
                      them in one call. The server stops at capacity
                      and reports who was skipped. */}
                  <div className="mt-4 rounded-xl border border-border p-3">
                    <p className="mb-2 text-sm font-medium text-text">{t.bulkAddStudents}</p>
                    <p className="mb-2 text-xs text-faint">{t.bulkAddHint}</p>
                    <div className="max-h-48 space-y-1 overflow-y-auto">
                      {allStudents
                        .filter((s) => !enrollments.some((e) => e.student_id === s.id))
                        .map((s) => (
                          <label key={s.id} className="flex min-h-12 cursor-pointer items-center gap-2 py-1 text-sm text-text">
                            <input
                              type="checkbox"
                              className="h-6 w-6 shrink-0"
                              checked={bulkIds.has(s.id)}
                              onChange={(e) => {
                                const next = new Set(bulkIds)
                                if (e.target.checked) next.add(s.id)
                                else next.delete(s.id)
                                setBulkIds(next)
                              }}
                            />
                            {s.full_name} · {gradeLabel(t, s.grade_level)}
                          </label>
                        ))}
                    </div>
                    <Button
                      variant="secondary"
                      type="button"
                      className="mt-2"
                      disabled={bulkIds.size === 0 || bulkBusy}
                      onClick={() => void bulkEnroll()}
                    >
                      {t.bulkAddStudents}
                      {bulkIds.size > 0 ? ` (${bulkIds.size})` : ''}
                    </Button>
                  </div>
                </>
              )}
            </div>

            {/* Phase 20A: group summary on click — attendance rate,
                average grade, and money for THIS group only (who
                paid / who did not). Money is owner/admin only. */}
            {summary && (
              <div className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.groupSummaryTitle}</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.attendanceRate}</p>
                    <p className="text-lg font-bold text-text">
                      {summary.attendance_rate_pct != null
                        ? `${summary.attendance_rate_pct}%`
                        : '—'}
                    </p>
                    <p className="text-xs text-faint">
                      {summary.present} ✓ · {summary.absent} ✗ · {summary.late} ◷
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.averageGrade}</p>
                    <p className="text-lg font-bold text-text">
                      {summary.average_percentage != null
                        ? `${summary.average_percentage}%`
                        : '—'}
                    </p>
                    <p className="text-xs text-faint">
                      {summary.exams_taken} · {t.tableExamsTaken}
                    </p>
                  </div>
                  {summary.money ? (
                    <>
                      <div className="rounded-xl bg-surface-muted p-3">
                        <p className="text-xs text-muted">{t.collectedCol}</p>
                        <p className="text-lg font-bold text-text">
                          <bdi>{formatEgp(summary.money.collected_piasters, lang)}</bdi>
                        </p>
                        <p className="text-xs text-faint">
                          {t.expectedCol}: {formatEgp(summary.money.expected_piasters, lang)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-surface-muted p-3">
                        <p className="text-xs text-muted">{t.remainingCol}</p>
                        <p className="text-lg font-bold text-text">
                          <bdi>{formatEgp(summary.money.remaining_piasters, lang)}</bdi>
                        </p>
                        <p className="text-xs text-faint">
                          {fmt(t.paidStudentsCount, { count: summary.money.paid_students })}
                          {' · '}
                          {fmt(t.unpaidStudentsCount, { count: summary.money.unpaid_students })}
                        </p>
                      </div>
                    </>
                  ) : null}
                </div>
                {summary.money && canSeeFinance && (
                  <div className="mt-4">
                    <h4 className="mb-2 text-sm font-semibold text-text">
                      {t.whoPaidTitle} · {t.moneyForGroupOnly}
                    </h4>
                    {summary.money.students.length > 0 ? (
                      <ul className="space-y-1 text-sm">
                        {summary.money.students.map((row) => (
                          <li key={row.student_id} className="flex items-center justify-between py-1">
                            <span className="text-text">{row.full_name ?? '—'}</span>
                            <span className={(row.remaining ?? 0) > 0 || row.status === 'unpaid' || row.status === 'partial' ? 'font-medium text-danger' : 'text-muted'}>
                              {/* Phase 21B: a student with no fees at
                                  all is NOT "paid" — and a fully
                                  waived student shows as waived, not
                                  paid (the backend now sends `waived`
                                  and `status` per student). */}
                              {row.status === 'none'
                                ? t.noFeeRecorded
                                : row.remaining == null
                                  ? row.status === 'paid'
                                    ? t.statusPaid
                                    : row.status === 'partial'
                                      ? t.statusPartial
                                      : t.statusUnpaid
                                  : row.remaining > 0
                                    ? fmt(t.feeRemainingShort, { amount: formatEgp(row.remaining, lang) })
                                  : (row.waived ?? 0) > 0
                                    ? fmt(t.waivedShort, { amount: formatEgp(row.waived ?? 0, lang) })
                                    : t.statusPaid}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-faint">{t.noMoneyForGroup}</p>
                    )}
                  </div>
                )}
              </div>
            )}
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
