import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Plus, Printer, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import PrintSheetDialog from '../components/PrintSheetDialog'
import { DataTable } from '../components/DataTable'
import QrCardsPrintDialog from '../components/QrCardsPrintDialog'
import { StudentPicker } from '../components/StudentPicker'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang, type Strings, gradeLabel } from '../lib/i18n'
import { egpToPiasters, formatMoney, piastersToEgp } from '../lib/format'
import {
  useBranches,
  useGroupEnrollments,
  useGroupSummary,
} from '../lib/queries'
import {
  useBulkEnroll,
  useCreateGroup,
  useDuplicateGroup,
  useEnrollStudent,
  useGroupsList,
  useUnenrollStudent,
  useUpdateGroup,
  type GroupPayload,
} from '../lib/queries-students'
import { formatSchedules, isGroupFull } from '../lib/phase20a'
import type { Branch, Group, GroupSchedule } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Money,
  MoneyText,
  PageHeader,
  Pagination,
  PercentText,
  Select,
  Skeleton,
  SkeletonRows,
  useClientPage,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'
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


/** Group form (create + edit share one RHF instance, like Students):
 *  Zod owns validation, errors render under the field via Field.
 *  Price/capacity stay strings in the form ('' = org price /
 *  unlimited) and convert at submit — piasters only via lib/format. */
function groupSchemaFor(t: Strings) {
  return z.object({
    name: z.string().trim().min(1, t.fieldRequired),
    grade_level: z.string().min(1, t.fieldRequired),
    schedule_note: z.string(),
    branch_id: z.string(),
    price_egp: z
      .string()
      .refine((v) => v === '' || Number(v) > 0, t.invalidPrice),
    capacity: z
      .string()
      .refine(
        (v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 1),
        t.invalidCapacity,
      ),
    schedules: z.array(
      z.object({
        weekday: z.number(),
        start_time: z.string().min(1, t.fieldRequired),
        end_time: z.string().nullable(),
      }),
    ),
  })
}
type GroupFormValues = z.infer<ReturnType<typeof groupSchemaFor>>

const EMPTY_GROUP_FORM: GroupFormValues = {
  name: '',
  grade_level: 'prep1',
  schedule_note: '',
  branch_id: '',
  price_egp: '',
  capacity: '',
  schedules: [],
}

function GroupFormFields({
  form,
  t,
  branchSelect,
}: {
  form: UseFormReturn<GroupFormValues>
  t: Strings
  branchSelect: ReactNode
}) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = form
  return (
    <>
      <Field label={t.groupName} required error={errors.name?.message}>
        <Input {...register('name')} />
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
      <Field label={t.scheduleNote}>
        <Input {...register('schedule_note')} />
      </Field>
      {branchSelect}
      <Field label={t.groupPrice} error={errors.price_egp?.message}>
        <Input
          type="number"
          min="0.01"
          step="0.01"
          {...register('price_egp')}
          placeholder={t.groupPriceHint}
          dir="ltr"
          className="ltr text-left"
        />
      </Field>
      <Field label={t.groupCapacity} error={errors.capacity?.message}>
        <Input
          type="number"
          min="1"
          step="1"
          {...register('capacity')}
          placeholder={t.groupCapacityHint}
          dir="ltr"
          className="ltr text-left"
        />
      </Field>
      <ScheduleEditor
        t={t}
        value={watch('schedules')}
        onChange={(next) => setValue('schedules', next, { shouldDirty: true })}
      />
    </>
  )
}

export default function Groups() {
  const { org, canManageStudents, canManageOrg, canSeeFinance, isOwner } = useAuth()
  const { t, lang } = useLang()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [formError, setFormError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<Group | null>(null)
  const [printGroup, setPrintGroup] = useState<Group | null>(null)
  const [printQrGroup, setPrintQrGroup] = useState<Group | null>(null)
  const [enrollStudentId, setEnrollStudentId] = useState('')
  const [bulkIds, setBulkIds] = useState<Set<string>>(new Set())
  const [bulkNames, setBulkNames] = useState<Record<string, string>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmUnenroll, setConfirmUnenroll] = useState<{
    studentId: string
    name: string
  } | null>(null)
  const [filterBranch, setFilterBranch] = useState('')

  const orgId = org?.organizationId
  const branchesQ = useBranches(orgId)
  const branches = branchesQ.data
  const activeBranches: Branch[] = (branches?.items ?? []).filter((b) => b.is_active)

  // Group A internals: list / enrollments / summary / student picker
  // are independent cached queries — one failing section shows its
  // own error + retry and never blanks the rest (Dashboard pattern).
  const groupsQ = useGroupsList(orgId, {
    page,
    branch_id: filterBranch || undefined,
  })
  const groups = groupsQ.data ?? null
  const enrollmentsQ = useGroupEnrollments(orgId, selected?.id)
  const enrollments = enrollmentsQ.data ?? []
  const summaryQ = useGroupSummary(orgId, selected?.id)
  const summary = summaryQ.data ?? null
  // Enroll/bulk-add use server-side search pickers (per_page 20);
  // the old fetch-all mounted every student twice (select +
  // checkbox list) and truncated at 2,000.
  const rosterPager = useClientPage(enrollments, 25)
  const moneyPager = useClientPage(summary?.money?.students ?? [], 25)
  const enrolledIds = useMemo(
    () => new Set(enrollments.map((e) => e.student_id)),
    [enrollments],
  )

  const createMutation = useCreateGroup(orgId)
  const updateMutation = useUpdateGroup(orgId)
  const duplicateMutation = useDuplicateGroup(orgId)
  const enrollMutation = useEnrollStudent(orgId)
  const unenrollMutation = useUnenrollStudent(orgId)
  const bulkEnrollMutation = useBulkEnroll(orgId)
  const busy =
    createMutation.isPending || updateMutation.isPending || enrollMutation.isPending
  const bulkBusy = bulkEnrollMutation.isPending

  const schema = useMemo(() => groupSchemaFor(t), [t])
  const form = useForm<GroupFormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_GROUP_FORM,
  })

  const openDetail = (g: Group) => {
    setSelected(g)
    setBulkIds(new Set())
    setBulkNames({})
    setEnrollStudentId('')
    form.reset({
      name: g.name,
      grade_level: g.grade_level,
      schedule_note: g.schedule_note ?? '',
      branch_id: g.branch_id,
      price_egp: g.price_piasters != null ? String(piastersToEgp(g.price_piasters)) : '',
      capacity: g.capacity != null ? String(g.capacity) : '',
      schedules: g.schedules ?? [],
    })
  }

  const toPayload = (values: GroupFormValues, editing: Group | null): GroupPayload => ({
    name: values.name.trim(),
    grade_level: values.grade_level,
    schedule_note: values.schedule_note || null,
    branch_id: values.branch_id || null,
    schedules: values.schedules,
    // Edit: 0 clears the override/capacity (back to org grade price /
    // unlimited); null means no change — so an empty field sends 0
    // only when the group had one set.
    price_piasters:
      values.price_egp === ''
        ? editing?.price_piasters != null
          ? 0
          : null
        : egpToPiasters(Number(values.price_egp)),
    capacity:
      values.capacity === ''
        ? editing?.capacity != null
          ? 0
          : null
        : Number(values.capacity),
  })

  const createGroup = async (values: GroupFormValues) => {
    if (!orgId || busy) return
    setFormError(null)
    try {
      await createMutation.mutateAsync(toPayload(values, null))
      form.reset(EMPTY_GROUP_FORM)
      setShowCreate(false)
      toast.success(t.groupCreated)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const updateGroup = async (values: GroupFormValues) => {
    if (!orgId || !selected || busy) return
    setFormError(null)
    try {
      const updated = await updateMutation.mutateAsync({
        groupId: selected.id,
        payload: toPayload(values, selected),
      })
      setSelected(updated)
      toast.success(t.saveChanges)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // Phase 18: copy a group for the next term (same grade/schedule,
  // no enrollments) and print its attendance/grades sheet.
  const onDuplicateGroup = async () => {
    if (!orgId || !selected || duplicateMutation.isPending) return
    setFormError(null)
    try {
      await duplicateMutation.mutateAsync(selected.id)
      toast.success(t.groupDuplicated)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const enroll = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || !enrollStudentId || busy) return
    setFormError(null)
    try {
      await enrollMutation.mutateAsync({
        groupId: selected.id,
        studentId: enrollStudentId,
      })
      setEnrollStudentId('')
      toast.success(t.studentEnrolled)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const unenroll = async (studentId: string, name: string) => {
    if (!orgId || !selected) return
    setFormError(null)
    try {
      await unenrollMutation.mutateAsync({ groupId: selected.id, studentId })
      toast.success(fmt(t.studentRemovedFromGroup, { name }))
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // Phase 20A: add many students at once. Partial success is
  // normal — the response says who was skipped and why (already
  // enrolled, group full, ...).
  const bulkEnroll = async () => {
    if (!orgId || !selected || bulkIds.size === 0) return
    setFormError(null)
    try {
      const result = await bulkEnrollMutation.mutateAsync({
        groupId: selected.id,
        studentIds: [...bulkIds],
      })
      setBulkIds(new Set())
      setBulkNames({})
      toast.success(fmt(t.bulkAddedCount, { count: result.added.length }))
      if (result.skipped.length > 0) {
        toast.info(fmt(t.bulkSkippedSome, { count: result.skipped.length }))
      }
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
          onDeleted={() => { setSelected(null); void queryClient.invalidateQueries({ queryKey: ['groups', orgId] }); void queryClient.invalidateQueries({ queryKey: ['teacher-hub', orgId] }) }}
        />
      )}
      <ConfirmDialog
        open={confirmUnenroll !== null}
        onOpenChange={(o) => !o && setConfirmUnenroll(null)}
        title={confirmUnenroll ? `${t.remove}: ${confirmUnenroll.name}` : ''}
        confirmLabel={t.remove}
        destructive
        busy={unenrollMutation.isPending}
        onConfirm={async () => {
          if (confirmUnenroll)
            await unenroll(confirmUnenroll.studentId, confirmUnenroll.name)
          setConfirmUnenroll(null)
        }}
      />
      <PageHeader
        title={t.groups}
        subtitle={t.groupsSubtitle}
        actions={
          canManageStudents ? (
            <Button
              onClick={() => {
                form.reset(EMPTY_GROUP_FORM)
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> {t.addGroup}
            </Button>
          ) : undefined
        }
      />

      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {formError}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addGroupTitle}</h2>
          <form onSubmit={form.handleSubmit(createGroup)} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <GroupFormFields
              form={form}
              t={t}
              branchSelect={
                <Field label={t.branchLabel}>
                  <Select {...form.register('branch_id')}>
                    <option value="">{t.defaultBranch}</option>
                    {activeBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              }
            />
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={busy}>{t.saveGroup}</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {groupsQ.isPending && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {groups && groups.items.length > 0 && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.groups}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{groups.total}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.tableStudentCount}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{groups.items.reduce((s, g) => s + g.student_count, 0)}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.groupFull}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-on-danger"><bdi>{groups.items.filter((g) => isGroupFull(g)).length}</bdi></p>
            </div>
          </div>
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
            className="min-w-0 flex-1 sm:w-52 sm:flex-none"
          >
            <option value="">{t.allBranches}</option>
            {(branches?.items ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {branchesQ.isError && (
        <div className="mb-4">
          <ErrorBox
            message={branchesQ.error instanceof Error ? apiErrorLabel(t, branchesQ.error.message) : t.unknownError}
            onRetry={() => void branchesQ.refetch()}
          />
        </div>
      )}
      {groupsQ.isPending ? (
        <Card className="p-4">
          <SkeletonRows rows={5} />
        </Card>
      ) : groupsQ.isError ? (
        <ErrorBox
          message={groupsQ.error instanceof Error ? apiErrorLabel(t, groupsQ.error.message) : t.unknownError}
          onRetry={() => void groupsQ.refetch()}
        />
      ) : groups && groups.items.length > 0 ? (
        <Card>
          <DataTable label={t.groups} minWidthClassName="min-w-[40rem]">
              <thead>
                <tr className="border-b border-border text-start text-muted">
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.gradeCol}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.branchLabel}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableSchedule}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tablePrice}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudentCount}</th>
                </tr>
              </thead>
              <tbody>
                {groups.items.map((g) => (
                  <tr
                    key={g.id}
                    className="cursor-pointer border-b border-border hover:bg-surface-muted"
                    onClick={() => openDetail(g)}
                  >
                    <td className="min-w-[10rem] break-words px-4 py-3 font-medium text-text">{g.name}</td>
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
                        ? <Money piasters={g.effective_price_piasters} />
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {g.capacity != null ? `${g.student_count}/${g.capacity}` : g.student_count}
                      {isGroupFull(g) && (
                        <span className="ms-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger-soft-text">
                          {t.groupFull}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTable>
          <Pagination page={page} perPage={20} total={groups.total} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <EmptyState
            message={filterBranch ? t.empty : t.noGroupsStat}
            action={canManageStudents && !filterBranch ? <Button onClick={() => { form.reset(EMPTY_GROUP_FORM); setShowCreate(true) }}>{t.addGroup}</Button> : undefined}
          />
        </Card>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{selected.name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={form.handleSubmit(updateGroup)} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <GroupFormFields
                form={form}
                t={t}
                branchSelect={
                  <Field label={t.branchLabel}>
                    <Select {...form.register('branch_id')}>
                      {(branches?.items ?? []).map((b) => (
                        <option
                          key={b.id}
                          value={b.id}
                          disabled={!b.is_active && b.id !== form.watch('branch_id')}
                        >
                          {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                          {!b.is_active ? t.inactiveSuffix : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                }
              />
              <div className="flex flex-wrap items-end gap-2">
                {canManageStudents && <Button type="submit" disabled={busy}>{t.saveChanges}</Button>}
                {canManageStudents && (
                  <Button variant="secondary" type="button" disabled={duplicateMutation.isPending} onClick={() => void onDuplicateGroup()}>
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
              {enrollmentsQ.isPending ? (
                <SkeletonRows rows={3} />
              ) : enrollmentsQ.isError ? (
                <ErrorBox
                  message={enrollmentsQ.error instanceof Error ? apiErrorLabel(t, enrollmentsQ.error.message) : t.unknownError}
                  onRetry={() => void enrollmentsQ.refetch()}
                />
              ) : enrollments.length > 0 ? (
                <>
                <div className="bb-avatars mb-2" aria-hidden="true">
                  {enrollments.slice(0, 5).map((en) => (
                    <span
                      key={en.student_id}
                      className="flex h-9 w-9 items-center justify-center bg-accent-soft text-sm font-bold text-accent-strong"
                    >
                      {en.full_name.trim().charAt(0) || '?'}
                    </span>
                  ))}
                </div>
                <ul className="space-y-1 text-sm">
                  {rosterPager.pageItems.map((en) => (
                    <li key={en.student_id} className="flex items-center justify-between gap-2 py-1">
                      <span className="min-w-0 break-words text-text">
                        {en.full_name} · {gradeLabel(t, en.grade_level)}
                      </span>
                      {canManageStudents && (
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setConfirmUnenroll({ studentId: en.student_id, name: en.full_name })
                          }
                        >
                          {t.remove}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {rosterPager.total > rosterPager.perPage && (
                  <Pagination page={rosterPager.page} perPage={rosterPager.perPage} total={rosterPager.total} onPage={rosterPager.setPage} />
                )}
                </>
              ) : (
                <p className="text-sm text-faint">{t.noEnrolledStudents}</p>
              )}

              {canManageStudents && (
                <>
                  <form onSubmit={enroll} className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <StudentPicker
                      orgId={orgId}
                      value={enrollStudentId}
                      onChange={(id) => setEnrollStudentId(id)}
                      placeholder={t.pickStudentToEnroll}
                      ariaLabel={t.pickStudentToEnroll}
                      excludeIds={enrolledIds}
                      className="flex-1"
                    />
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

                  {/* Phase 20A: bulk add — search and tap several
                      students, add them in one call. The server
                      stops at capacity and reports who was
                      skipped. Search picker, not a checkbox list
                      of the whole org (3,000 DOM rows before). */}
                  <div className="mt-4 rounded-xl border border-border p-3">
                    <p className="mb-2 text-sm font-medium text-text">{t.bulkAddStudents}</p>
                    <p className="mb-2 text-xs text-faint">{t.bulkAddHint}</p>
                    <StudentPicker
                      orgId={orgId}
                      value=""
                      onChange={(id, student) => {
                        if (!id || !student) return
                        setBulkIds((prev) => new Set(prev).add(id))
                        setBulkNames((prev) => ({
                          ...prev,
                          [id]: `${student.full_name} · ${gradeLabel(t, student.grade_level)}`,
                        }))
                      }}
                      placeholder={t.pickStudentToEnroll}
                      ariaLabel={t.bulkAddStudents}
                      excludeIds={new Set([...enrolledIds, ...bulkIds])}
                    />
                    {bulkIds.size > 0 && (
                      <ul className="mt-3 space-y-1 text-sm">
                        {[...bulkIds].map((id) => (
                          <li key={id} className="flex min-h-12 items-center justify-between gap-2 py-1">
                            <span className="min-w-0 break-words text-text">{bulkNames[id] ?? id}</span>
                            <Button
                              variant="ghost"
                              type="button"
                              onClick={() => {
                                setBulkIds((prev) => {
                                  const next = new Set(prev)
                                  next.delete(id)
                                  return next
                                })
                              }}
                            >
                              {t.remove}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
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
            {summaryQ.isPending ? (
              <div className="mt-6 border-t border-border pt-4">
                <SkeletonRows rows={2} />
              </div>
            ) : summaryQ.isError ? (
              <div className="mt-6 border-t border-border pt-4">
                <ErrorBox
                  message={summaryQ.error instanceof Error ? apiErrorLabel(t, summaryQ.error.message) : t.unknownError}
                  onRetry={() => void summaryQ.refetch()}
                />
              </div>
            ) : summary ? (
              <div className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.groupSummaryTitle}</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.attendanceRate}</p>
                    <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg">
                      <PercentText
                        rate={
                          summary.attendance_rate_pct == null
                            ? null
                            : summary.attendance_rate_pct * 0.01
                        }
                      />
                    </p>
                    <p className="text-xs text-faint">
                      {summary.present} ✓ · {summary.absent} ✗ · {summary.late} ◷
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.averageGrade}</p>
                    <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg">
                      <PercentText
                        rate={
                          summary.average_percentage == null
                            ? null
                            : summary.average_percentage * 0.01
                        }
                      />
                    </p>
                    <p className="text-xs text-faint">
                      {summary.exams_taken} · {t.tableExamsTaken}
                    </p>
                  </div>
                  {summary.money ? (
                    <>
                      <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                        <p className="text-xs text-muted">{t.collectedCol}</p>
                        <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg">
                          <MoneyText value={formatMoney(summary.money.collected_piasters, lang)} />
                        </p>
                        <p className="text-xs text-faint">
                          {t.expectedCol}: <MoneyText value={formatMoney(summary.money.expected_piasters, lang)} />
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                        <p className="text-xs text-muted">{t.remainingCol}</p>
                        <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg">
                          <MoneyText value={formatMoney(summary.money.remaining_piasters, lang)} />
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
                      <>
                      <ul className="space-y-1 text-sm">
                        {moneyPager.pageItems.map((row) => (
                          <li key={row.student_id} className="flex items-center justify-between gap-2 py-1">
                            <span className="min-w-0 break-words text-text">{row.full_name ?? '—'}</span>
                            <span className={`shrink-0 ps-2 text-end ${(row.remaining ?? 0) > 0 || row.status === 'unpaid' || row.status === 'partial' ? 'font-medium text-danger' : 'text-muted'}`}>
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
                                    ? fmt(t.feeRemainingShort, { amount: formatMoney(row.remaining, lang) })
                                  : (row.waived ?? 0) > 0
                                    ? fmt(t.waivedShort, { amount: formatMoney(row.waived ?? 0, lang) })
                                    : t.statusPaid}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {moneyPager.total > moneyPager.perPage && (
                        <Pagination page={moneyPager.page} perPage={moneyPager.perPage} total={moneyPager.total} onPage={moneyPager.setPage} />
                      )}
                      </>
                    ) : (
                      <p className="text-sm text-faint">{t.noMoneyForGroup}</p>
                    )}
                  </div>
                )}
              </div>
            ) : null}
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
