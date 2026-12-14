import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useSearchParams } from 'react-router-dom'
import { Printer, QrCode, ScanLine } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { useGroupEnrollments } from '../lib/queries'
import {
  attendanceMarksFor,
  useAttendanceRecords,
  useAttendanceSummary,
  useCorrectAttendance,
  useGroupStudentCodes,
  useGroupsPicker,
  useRecordAttendance,
  useRosterSearch,
  useScanAttendance,
} from '../lib/queries-students'
import type { ScanResult } from '../lib/phase19'
import { pendingAttendance, queueAttendance } from '../lib/offlineQueue' // Phase 23A
import QrScanner from '../components/QrScanner'
import { DataTable } from '../components/DataTable'
import QrCardDialog from '../components/QrCardDialog'
import QrCardsPrintDialog from '../components/QrCardsPrintDialog'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { toast } from 'sonner'
import type {
  AttendanceRecord,
  AttendanceStatus,
  Enrollment,
} from '../lib/types'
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
  PercentText,
  Select,
  SkeletonRows,
  StatusBadge,
} from '../components/ui'

type Tab = 'record' | 'list' | 'summary'

function todayIso(): string {
  // Local calendar date (Cairo), not UTC — toISOString() is still
  // yesterday in the early morning hours.
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Attendance() {
  const { org, canManageStudents } = useAuth()
  const { t } = useLang()
  const STATUS_LABELS: Record<AttendanceStatus, string> = {
    present: t.statusPresent,
    absent: t.statusAbsent,
    late: t.statusLate,
  }
  const [searchParams] = useSearchParams()
  // Phase 11: the teacher home deep-links here with ?group_id= so the right
  // group is preselected instead of defaulting to the first one.
  const requestedGroupId = searchParams.get('group_id') ?? ''
  const [tab, setTab] = useState<Tab>('record')
  const [groupId, setGroupId] = useState('')
  const [sessionDate, setSessionDate] = useState(todayIso())
  // Phase 18: roster search by name OR student code — the search box
  // queries GET /students?q= (the backend matches the code too) and
  // the roster shows each student's code next to their name.
  const [rosterSearch, setRosterSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(rosterSearch.trim()), 300)
    return () => clearTimeout(handle)
  }, [rosterSearch])
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({})
  const marksGroupRef = useRef<string>('')
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  // Gap wave: attendance correction (PATCH /attendance/{id}) — a
  // wrong mark can now be fixed from the records table.
  const [correcting, setCorrecting] = useState<AttendanceRecord | null>(null)
  const [correctStatus, setCorrectStatus] = useState<AttendanceStatus>('present')
  const [recPage, setRecPage] = useState(1)
  const [sumPage, setSumPage] = useState(1)

  // Phase 19: QR scan mode (camera) alongside the manual marking list.
  const [mode, setMode] = useState<'manual' | 'scan'>('manual')
  const [scanHistory, setScanHistory] = useState<ScanResult[]>([])
  const [scanError, setScanError] = useState<string | null>(null)
  const [qrStudent, setQrStudent] = useState<Enrollment | null>(null)
  const [printAllQr, setPrintAllQr] = useState(false)

  const orgId = org?.organizationId

  // Group A internals: groups / roster / codes / search / records /
  // summary are independent cached queries — one failing section
  // shows its own error + retry, never blanks the page (the old
  // shared `error` state replaced the whole screen).
  const groupsQ = useGroupsPicker(orgId)
  const groups = groupsQ.data ?? []
  const enrollmentsQ = useGroupEnrollments(
    orgId,
    tab === 'record' ? groupId || undefined : undefined,
  )
  const enrollments = enrollmentsQ.data ?? []
  const codesQ = useGroupStudentCodes(orgId, groupId || undefined, tab === 'record')
  const searchQ = useRosterSearch(
    orgId,
    groupId || undefined,
    tab === 'record' ? debouncedSearch : '',
  )
  const codeMap = { ...(codesQ.data ?? {}), ...(searchQ.data?.codes ?? {}) }
  const visibleEnrollments =
    debouncedSearch && searchQ.data
      ? enrollments.filter((en) => searchQ.data.ids.includes(en.student_id))
      : enrollments

  // Phase H3: the marking list is virtualized — a group can hold hundreds
  // of students and only the visible rows (plus a small overscan) live in
  // the DOM. `measureElement` falls back to the two-line row estimate
  // (name line + segmented status line) when the browser reports 0
  // (e.g. jsdom in tests).
  const markingListRef = useRef<HTMLDivElement>(null)
  const rowVirtualizer = useVirtualizer({
    count: visibleEnrollments.length,
    getScrollElement: () => markingListRef.current,
    estimateSize: () => 136,
    overscan: 5,
    initialRect: { width: 800, height: 480 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement
      if (!el) return () => {}
      const report = () => {
        const rect = el.getBoundingClientRect()
        cb({ width: rect.width || 800, height: rect.height || 480 })
      }
      report()
      if (typeof ResizeObserver === 'undefined') return () => {}
      const ro = new ResizeObserver(report)
      ro.observe(el)
      return () => ro.disconnect()
    },
    measureElement: (el) => el.getBoundingClientRect().height || 136,
  })
  const recordsQ = useAttendanceRecords(
    orgId,
    { group_id: groupId || undefined, page: recPage },
    tab === 'list',
  )
  const records = recordsQ.data ?? null
  const summaryQ = useAttendanceSummary(
    orgId,
    { group_id: groupId || undefined, page: sumPage },
    tab === 'summary',
  )
  const summary = summaryQ.data ?? null

  const recordMutation = useRecordAttendance(orgId)
  const correctMutation = useCorrectAttendance(orgId)
  const scanMutation = useScanAttendance(orgId)
  const saving = recordMutation.isPending
  const correctBusy = correctMutation.isPending
  const scanBusy = scanMutation.isPending

  // Preselect the deep-linked group, else the first group.
  useEffect(() => {
    if (!groupsQ.data || groupsQ.data.length === 0) return
    const requested = groupsQ.data.find((g) => g.id === requestedGroupId)
    if (requested && groupId !== requested.id) setGroupId(requested.id)
    else if (!groupId) setGroupId(groupsQ.data[0].id)
    // groupId intentionally read once per groups load, not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupsQ.data, requestedGroupId])

  // Marks: default present, but never wipe marks already set when
  // the roster refetches or the teacher returns to this tab.
  useEffect(() => {
    if (!enrollmentsQ.data) return
    const groupChanged = marksGroupRef.current !== groupId
    marksGroupRef.current = groupId
    setMarks((prev) => attendanceMarksFor(prev, enrollmentsQ.data, groupChanged))
  }, [enrollmentsQ.data, groupId])

  const handleScan = useCallback(
    async (payload: string) => {
      if (!orgId || !groupId || scanBusy) return
      setScanError(null)
      try {
        const res = await scanMutation.mutateAsync({
          groupId,
          payload,
          sessionDate,
        })
        setScanHistory((h) => [res, ...h].slice(0, 10))
        if (res.already_recorded) {
          toast.info(fmt(t.scanAlreadyRecorded, { name: res.full_name }))
        } else {
          toast.success(fmt(t.scanRecorded, { name: res.full_name }))
        }
      } catch (err) {
        setScanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
    },
    // scanMutation identity changes per render; its mutateAsync is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgId, groupId, sessionDate, scanBusy, t],
  )

  const correctRecord = async () => {
    if (!orgId || !correcting) return
    try {
      await correctMutation.mutateAsync({
        recordId: correcting.id,
        status: correctStatus,
      })
      toast.success(t.attendanceCorrected)
      setCorrecting(null)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const submitSession = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !groupId || saving) return
    setFormError(null)
    setSuccess(null)
    const recordsBody = enrollments.map((en) => ({
      student_id: en.student_id,
      status: marks[en.student_id] ?? 'present',
    }))
    try {
      await recordMutation.mutateAsync({
        group_id: groupId,
        session_date: sessionDate,
        records: recordsBody,
      })
      const message = fmt(
        t[recordsBody.length === 1 ? 'attendanceRecordedOne' : 'attendanceRecordedOther'],
        { count: recordsBody.length },
      )
      setSuccess(message)
      toast.success(message)
    } catch (err) {
      // Phase 23A offline mode: network failure (or browser offline)
      // queues the session in IndexedDB; Layout replays on reconnect.
      const offline = typeof navigator !== 'undefined' && !navigator.onLine
      if (offline || err instanceof TypeError) {
        await queueAttendance({
          organizationId: orgId, groupId, sessionDate, records: recordsBody,
        })
        const pending = await pendingAttendance()
        const message = fmt(t.offlineQueued, { count: pending.length })
        setSuccess(message)
        toast.info(message)
      } else {
        setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
    }
  }

  if (!orgId) {
    return <PageHeader title={t.attendance} subtitle={t.noOrgShort} />
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'record', label: t.recordSession },
    { id: 'list', label: t.recordsTab },
    { id: 'summary', label: t.summaryTab },
  ]

  return (
    <div>
      <PageHeader title={t.attendance} subtitle={t.attendanceSubtitle} />

      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Button
            key={t.id}
            variant={tab === t.id ? 'primary' : 'secondary'}
            className="flex-1 px-3 sm:flex-none"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {tab === 'record' && enrollments.length > 0 && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.tableStudentCount}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{enrollments.length}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.statusPresent}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-success px-3 py-0.5 text-on-success"><bdi>{enrollments.filter((en) => (marks[en.student_id] ?? 'present') === 'present').length}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.statusAbsent}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-on-danger"><bdi>{enrollments.filter((en) => marks[en.student_id] === 'absent').length}</bdi></p>
            </div>
          </div>
        </Card>
      )}

      <Card className="mb-4 p-4">
        {groupsQ.isPending ? (
          <SkeletonRows rows={1} />
        ) : groupsQ.isError ? (
          <ErrorBox
            message={groupsQ.error instanceof Error ? apiErrorLabel(t, groupsQ.error.message) : t.unknownError}
            onRetry={() => void groupsQ.refetch()}
          />
        ) : groups.length === 0 ? (
          <EmptyState message={t.noGroupsStat} />
        ) : (
        <>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t.groupSingular} className="min-w-0 flex-1 sm:flex-none">
            <Select value={groupId} onChange={(e) => { setGroupId(e.target.value); setRecPage(1); setSumPage(1) }} className="w-full sm:w-56">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {gradeLabel(t, g.grade_level)}
                </option>
              ))}
            </Select>
          </Field>
          {tab === 'record' && (
            <Field label={t.sessionDate} className="min-w-0 flex-1 sm:flex-none">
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
        {tab === 'record' && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant={mode === 'scan' ? 'primary' : 'secondary'}
              onClick={() => setMode('scan')}
            >
              <ScanLine className="h-4 w-4" /> {t.scanQr}
            </Button>
            <Button
              variant={mode === 'manual' ? 'primary' : 'secondary'}
              onClick={() => setMode('manual')}
            >
              {t.manualRecord}
            </Button>
            <Button variant="secondary" onClick={() => setPrintAllQr(true)} disabled={!groupId}>
              <Printer className="h-4 w-4" /> {t.printAllQrCards}
            </Button>
          </div>
        )}
        </>
        )}
      </Card>

      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {formError}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success-soft-text">
          {success}
        </div>
      )}

      {tab === 'record' && mode === 'scan' && (
        <Card className="mb-4 p-4">
          <h2 className="mb-2 font-bold text-text">{t.scanQrTitle}</h2>
          <QrScanner onScan={(p) => void handleScan(p)} onFallback={() => setMode('manual')} />
          {scanError && (
            <p className="mt-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
              {scanError}
            </p>
          )}
          {scanHistory.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 font-semibold text-text">{t.scanHistory}</h3>
              <ul className="space-y-1 text-sm">
                {scanHistory.map((s) => (
                  <li
                    key={s.record.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ${
                      s.already_recorded ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success-soft-text'
                    }`}
                  >
                    <span className="min-w-0 break-words font-medium">
                      {s.full_name}
                      {s.code ? <span className="ms-2 ltr" dir="ltr">#{s.code}</span> : null}
                    </span>
                    <span>
                      {s.already_recorded
                        ? fmt(t.scanAlreadyRecorded, { name: s.full_name })
                        : fmt(t.scanRecorded, { name: s.full_name })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {/* No group selected yet (groups loading / failed / none):
          the roster query is disabled, and a disabled query stays
          isPending forever — rendering this card then left a loading
          skeleton under the groups error/empty state. The picker
          card above already shows that state; the roster card (and
          its isLoading skeleton, i.e. actually fetching) appears
          only once a group is chosen. */}
      {tab === 'record' && mode === 'manual' && groupId && (
        <Card>
          {enrollmentsQ.isLoading ? (
            <div className="p-4">
              <SkeletonRows rows={4} />
            </div>
          ) : enrollmentsQ.isError ? (
            <div className="p-4">
              <ErrorBox
                message={enrollmentsQ.error instanceof Error ? apiErrorLabel(t, enrollmentsQ.error.message) : t.unknownError}
                onRetry={() => void enrollmentsQ.refetch()}
              />
            </div>
          ) : enrollments.length === 0 ? (
            <EmptyState message={t.noStudentsInGroup} />
          ) : (
            <>
              <div className="border-b border-border p-4">
                {searchQ.isError && (
                  <div className="mb-3">
                    <ErrorBox
                      message={searchQ.error instanceof Error ? apiErrorLabel(t, searchQ.error.message) : t.unknownError}
                      onRetry={() => void searchQ.refetch()}
                    />
                  </div>
                )}
                <Input
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder={t.searchRoster}
                  aria-label={t.searchRoster}
                />
              </div>
              {visibleEnrollments.length === 0 ? (
                <EmptyState message={t.noRosterMatch} />
              ) : (
            <form onSubmit={submitSession}>
              {/* Virtualized marking list: only visible rows are rendered. */}
              <div
                ref={markingListRef}
                data-testid="marking-list"
                className="max-h-[600px] overflow-y-auto"
              >
                <div
                  className="relative w-full"
                  style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const en = visibleEnrollments[virtualRow.index]
                    const currentMark = marks[en.student_id] ?? 'present'
                    return (
                      <div
                        key={en.student_id}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        className="absolute start-0 top-0 flex w-full flex-col gap-2 border-b border-border px-4 py-3"
                        style={{ transform: `translateY(${virtualRow.start}px)` }}
                      >
                        {/* Line 1: the FULL name wraps — never truncated
                            to make room for the status buttons. */}
                        <div className="flex items-start gap-2">
                          <span className="min-w-0 flex-1 break-words font-medium leading-6 text-text">
                            {en.full_name}
                            {codeMap[en.student_id] ? (
                              <span className="ms-2 inline-block rounded-full bg-surface-muted px-2 py-0.5 align-middle text-xs font-semibold text-muted ltr" dir="ltr">
                                #{codeMap[en.student_id]}
                              </span>
                            ) : null}
                            <span className="ms-2 text-sm font-normal text-muted">
                              {gradeLabel(t, en.grade_level)}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setQrStudent(en)}
                            aria-label={`${t.qrCard}: ${en.full_name}`}
                            title={t.qrCard}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted transition hover:text-text active:scale-[0.97]"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                        </div>
                        {/* Line 2: segmented 3-status control, full
                            width, >=48px targets, named per student. */}
                        <div
                          role="group"
                          aria-label={`${t.tableStatus}: ${en.full_name}`}
                          className="flex w-full gap-1 rounded-xl bg-surface-muted p-1"
                        >
                          {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map(
                            (status) => {
                              const active = currentMark === status
                              return (
                                <button
                                  key={status}
                                  type="button"
                                  aria-pressed={active}
                                  aria-label={`${en.full_name}: ${STATUS_LABELS[status]}`}
                                  onClick={() =>
                                    setMarks((m) => ({ ...m, [en.student_id]: status }))
                                  }
                                  className={`min-h-12 flex-1 rounded-lg px-2.5 text-sm transition active:scale-[0.97] sm:px-3 ${
                                    active
                                      ? `font-extrabold shadow-sm ring-2 ring-inset ring-white/70 ${
                                          status === 'present'
                                            ? 'bg-success text-on-success'
                                            : status === 'absent'
                                              ? 'bg-danger text-on-danger'
                                              : 'bg-warning text-on-warning'
                                        }`
                                      : 'font-semibold text-muted hover:bg-surface hover:text-text'
                                  }`}
                                >
                                  {STATUS_LABELS[status]}
                                </button>
                              )
                            },
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
              {canManageStudents && (
                <div className="p-4">
                  <Button type="submit" disabled={saving}>{t.saveSessionAttendance}</Button>
                </div>
              )}
            </form>
              )}
            </>
          )}
        </Card>
      )}

      {tab === 'list' && (
        <Card>
          {recordsQ.isLoading ? (
            <div className="p-4">
              <SkeletonRows rows={4} />
            </div>
          ) : recordsQ.isError ? (
            <div className="p-4">
              <ErrorBox
                message={recordsQ.error instanceof Error ? apiErrorLabel(t, recordsQ.error.message) : t.unknownError}
                onRetry={() => void recordsQ.refetch()}
              />
            </div>
          ) : records && records.items.length > 0 ? (
            <>
              <DataTable label={t.recordsTab} minWidthClassName="min-w-[36rem]">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStatus}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.attendanceCorrectBtn}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.items.map((r) => (
                      <tr key={r.id} className="border-b border-border">
                        <td className="px-4 py-3 font-medium text-text">
                          {r.student_name ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-muted">{r.group_name ?? '—'}</td>
                        <td className="px-4 py-3 text-muted">
                          <DateText iso={r.session_date} />
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <StatusBadge kind="attendance" value={r.status} />
                        </td>
                        <td className="px-2 py-1">
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-12"
                            onClick={() => {
                              setCorrecting(r)
                              setCorrectStatus(r.status)
                            }}
                          >
                            {t.attendanceCorrectBtn}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
              <Pagination page={recPage} perPage={20} total={records.total} onPage={setRecPage} />
            </>
          ) : (
            <EmptyState message={t.empty} />
          )}
        </Card>
      )}

      {tab === 'summary' && (
        <Card>
          {summaryQ.isLoading ? (
            <div className="p-4">
              <SkeletonRows rows={4} />
            </div>
          ) : summaryQ.isError ? (
            <div className="p-4">
              <ErrorBox
                message={summaryQ.error instanceof Error ? apiErrorLabel(t, summaryQ.error.message) : t.unknownError}
                onRetry={() => void summaryQ.refetch()}
              />
            </div>
          ) : summary && summary.items.length > 0 ? (
            <>
              <DataTable label={t.summaryTab} minWidthClassName="min-w-[36rem]">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.statusPresent}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.statusAbsent}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.statusLate}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.total}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableRate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.items.map((row) => (
                      <tr key={row.student_id} className="border-b border-border">
                        <td className="px-4 py-3 font-medium text-text">{row.full_name}</td>
                        <td className="px-4 py-3 text-muted">{row.present}</td>
                        <td className="px-4 py-3 text-muted">{row.absent}</td>
                        <td className="px-4 py-3 text-muted">{row.late}</td>
                        <td className="px-4 py-3 text-muted">{row.total}</td>
                        <td className="px-4 py-3 text-muted">
                          <PercentText rate={row.rate} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
              <Pagination page={sumPage} perPage={20} total={summary.total} onPage={setSumPage} />
            </>
          ) : (
            <EmptyState />
          )}
        </Card>
      )}

      <ConfirmDialog
        open={correcting !== null}
        onOpenChange={(o) => !o && setCorrecting(null)}
        title={fmt(t.attendanceCorrectTitle, {
          name: correcting?.student_name ?? '',
        })}
        confirmLabel={t.save}
        busy={correctBusy}
        onConfirm={correctRecord}
      >
        <Field label={t.tableStatus}>
          <Select
            value={correctStatus}
            onChange={(e) => setCorrectStatus(e.target.value as AttendanceStatus)}
          >
            {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </Field>
      </ConfirmDialog>
      {qrStudent && orgId && (
        <QrCardDialog
          orgId={orgId}
          studentId={qrStudent.student_id}
          studentName={qrStudent.full_name}
          groupName={groups.find((g) => g.id === groupId)?.name}
          onClose={() => setQrStudent(null)}
        />
      )}
      {printAllQr && orgId && groupId && (
        <QrCardsPrintDialog
          orgId={orgId}
          groupId={groupId}
          groupName={groups.find((g) => g.id === groupId)?.name ?? ''}
          onClose={() => setPrintAllQr(false)}
        />
      )}
    </div>
  )
}
