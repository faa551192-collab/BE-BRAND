import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useSearchParams } from 'react-router-dom'
import { Printer, QrCode, ScanLine } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { scanAttendance, type ScanResult } from '../lib/phase19'
import { pendingAttendance, queueAttendance } from '../lib/offlineQueue' // Phase 23A
import QrScanner from '../components/QrScanner'
import QrCardDialog from '../components/QrCardDialog'
import QrCardsPrintDialog from '../components/QrCardsPrintDialog'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { toast } from 'sonner'
import type {
  AttendanceRecord,
  AttendanceStatus,
  Enrollment,
  Group,
  Page,
  AttendanceSummaryRow,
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

type Tab = 'record' | 'list' | 'summary'

function todayIso(): string {
  // Local calendar date (Cairo), not UTC — toISOString() is still
  // yesterday in the early morning hours.
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Attendance() {
  const { org, canManageStudents } = useAuth()
  const { t, lang } = useLang()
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
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [sessionDate, setSessionDate] = useState(todayIso())
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  // Phase 18: roster search by name OR student code — the search box
  // queries GET /students?q= (the backend matches the code too) and
  // the roster shows each student's code next to their name.
  const [rosterSearch, setRosterSearch] = useState('')
  const [codeMap, setCodeMap] = useState<Record<string, string | null>>({})
  /** Student ids matching the current search; null = no search active. */
  const [searchIds, setSearchIds] = useState<string[] | null>(null)
  const visibleEnrollments =
    searchIds === null
      ? enrollments
      : enrollments.filter((en) => searchIds.includes(en.student_id))
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({})
  // Phase H3: the marking list is virtualized — a group can hold hundreds
  // of students and only the visible rows (plus a small overscan) live in
  // the DOM. `measureElement` falls back to the 64px estimate when the
  // browser reports 0 (e.g. jsdom in tests).
  const markingListRef = useRef<HTMLDivElement>(null)
  const rowVirtualizer = useVirtualizer({
    count: visibleEnrollments.length,
    getScrollElement: () => markingListRef.current,
    estimateSize: () => 64,
    overscan: 5,
    // The list box is 480px tall (max-h-[480px]); give the virtualizer
    // that viewport up front so the first rows render before the
    // browser measures the box (in jsdom it never does).
    initialRect: { width: 800, height: 480 },
    // The default observer reports the measured box height — 0 in
    // jsdom, which would hide every row. Fall back to the 480px box
    // height whenever the measurement comes back 0; a real browser
    // always measures a real height, so this never triggers there.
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
    measureElement: (el) => el.getBoundingClientRect().height || 64,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [records, setRecords] = useState<Page<AttendanceRecord> | null>(null)
  // Gap wave: attendance correction (PATCH /attendance/{id}) — a
  // wrong mark can now be fixed from the records table.
  const [correcting, setCorrecting] = useState<AttendanceRecord | null>(null)
  const [correctStatus, setCorrectStatus] = useState<AttendanceStatus>('present')
  const [correctBusy, setCorrectBusy] = useState(false)
  const [recPage, setRecPage] = useState(1)
  const [summary, setSummary] = useState<Page<AttendanceSummaryRow> | null>(null)
  const [sumPage, setSumPage] = useState(1)

  // Phase 19: QR scan mode (camera) alongside the manual marking list.
  const [mode, setMode] = useState<'manual' | 'scan'>('manual')
  const [scanHistory, setScanHistory] = useState<ScanResult[]>([])
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanBusy, setScanBusy] = useState(false)
  const [qrStudent, setQrStudent] = useState<Enrollment | null>(null)
  const [printAllQr, setPrintAllQr] = useState(false)

  const orgId = org?.organizationId

  const handleScan = useCallback(
    async (payload: string) => {
      if (!orgId || !groupId || scanBusy) return
      setScanBusy(true)
      setScanError(null)
      try {
        const res = await scanAttendance(orgId, groupId, payload, sessionDate)
        setScanHistory((h) => [res, ...h].slice(0, 10))
      } catch (err) {
        setScanError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      } finally {
        setScanBusy(false)
      }
    },
    [orgId, groupId, sessionDate, scanBusy],
  )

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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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

  // Phase 18: codes for the roster rows (one /students call per
  // group, per_page=100 — the common case for a prep group).
  const loadCodes = useCallback(async () => {
    if (!orgId || !groupId) return
    try {
      const data = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, group_id: groupId, per_page: 100 })}`,
      )
      const map: Record<string, string | null> = {}
      for (const s of data.items) map[s.id] = s.code ?? null
      setCodeMap(map)
    } catch {
      setCodeMap({})
    }
  }, [orgId, groupId])

  useEffect(() => {
    if (tab === 'record') void loadCodes()
  }, [tab, loadCodes])

  // Phase 18: the roster search box queries GET /students?q= — the
  // backend matches the student name OR the code — and the roster
  // narrows to the matching ids (debounced so typing does not fire
  // a request per keystroke).
  useEffect(() => {
    if (!orgId || !groupId) return
    const term = rosterSearch.trim()
    if (!term) {
      setSearchIds(null)
      return
    }
    const handle = setTimeout(() => {
      void (async () => {
        try {
          const data = await api<Page<Student>>(
            `/students${qs({ organization_id: orgId, group_id: groupId, q: term, per_page: 100 })}`,
          )
          setSearchIds(data.items.map((s) => s.id))
          setCodeMap((m) => {
            const next = { ...m }
            for (const s of data.items) next[s.id] = s.code ?? null
            return next
          })
        } catch {
          setSearchIds([])
        }
      })()
    }, 300)
    return () => clearTimeout(handle)
  }, [rosterSearch, orgId, groupId])

  const loadRecords = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<AttendanceRecord>>(
        `/attendance${qs({ organization_id: orgId, group_id: groupId || undefined, page: recPage, per_page: 20 })}`,
      )
      setRecords(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }, [orgId, groupId, sumPage])

  useEffect(() => {
    if (tab === 'list') void loadRecords()
    if (tab === 'summary') void loadSummary()
  }, [tab, loadRecords, loadSummary])

  const correctRecord = async () => {
    if (!orgId || !correcting) return
    setCorrectBusy(true)
    try {
      const updated = await api<AttendanceRecord>(
        `/attendance/${correcting.id}${qs({ organization_id: orgId })}`,
        { method: 'PATCH', body: { status: correctStatus } },
      )
      setRecords((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((r) =>
                r.id === updated.id ? { ...r, status: updated.status } : r,
              ),
            }
          : prev,
      )
      toast.success(t.attendanceCorrected)
      setCorrecting(null)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setCorrectBusy(false)
    }
  }

  const submitSession = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !groupId || saving) return
    setSaving(true)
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
      setSuccess(fmt(t[recordsBody.length === 1 ? 'attendanceRecordedOne' : 'attendanceRecordedOther'], { count: recordsBody.length }))
    } catch (err) {
      // Phase 23A offline mode: network failure (or browser offline)
      // queues the session in IndexedDB; Layout replays on reconnect.
      const offline = typeof navigator !== 'undefined' && !navigator.onLine
      if (offline || err instanceof TypeError) {
        await queueAttendance({
          organizationId: orgId, groupId, sessionDate, records: recordsBody,
        })
        const pending = await pendingAttendance()
        setSuccess(fmt(t.offlineQueued, { count: pending.length }))
      } else {
        setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
    } finally {
      setSaving(false)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.attendance} subtitle={t.noOrgShort} />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void loadGroups()} />

  const tabs: { id: Tab; label: string }[] = [
    { id: 'record', label: t.recordSession },
    { id: 'list', label: t.recordsTab },
    { id: 'summary', label: t.summaryTab },
  ]

  return (
    <div>
      <PageHeader title={t.attendance} subtitle={t.attendanceSubtitle} />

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
          <Field label={t.groupSingular}>
            <Select value={groupId} onChange={(e) => { setGroupId(e.target.value); setRecPage(1); setSumPage(1) }} className="w-full sm:w-56">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {gradeLabel(t, g.grade_level)}
                </option>
              ))}
            </Select>
          </Field>
          {tab === 'record' && (
            <Field label={t.sessionDate}>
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
      </Card>

      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {success}
        </div>
      )}

      {tab === 'record' && mode === 'scan' && (
        <Card className="mb-4 p-4">
          <h2 className="mb-2 font-bold text-text">{t.scanQrTitle}</h2>
          <QrScanner onScan={(p) => void handleScan(p)} onFallback={() => setMode('manual')} />
          {scanError && (
            <p className="mt-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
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
                    className={`flex items-center justify-between rounded-lg px-3 py-2 ${
                      s.already_recorded ? 'bg-amber-500/10 text-amber-700' : 'bg-emerald-500/10 text-emerald-700'
                    }`}
                  >
                    <span className="font-medium">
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

      {tab === 'record' && mode === 'manual' && (
        <Card>
          {enrollments.length === 0 ? (
            <EmptyState message={t.noStudentsInGroup} />
          ) : (
            <>
              <div className="border-b border-border p-4">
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
                className="max-h-[480px] overflow-y-auto"
              >
                <div
                  className="relative w-full"
                  style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const en = visibleEnrollments[virtualRow.index]
                    return (
                      <div
                        key={en.student_id}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        className="absolute start-0 top-0 flex w-full items-center gap-2 border-b border-border px-4 py-2"
                        style={{ transform: `translateY(${virtualRow.start}px)` }}
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-text">
                          {en.full_name}
                          {codeMap[en.student_id] ? (
                            <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
                              #{codeMap[en.student_id]}
                            </span>
                          ) : null}
                        </span>
                        <span className="hidden w-20 shrink-0 text-sm text-muted min-[420px]:block">
                          {gradeLabel(t, en.grade_level)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQrStudent(en)}
                          aria-label={`${t.qrCard}: ${en.full_name}`}
                          title={t.qrCard}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted hover:text-text"
                        >
                          <QrCode className="h-4 w-4" />
                        </button>
                        <div className="flex shrink-0 gap-1">
                          {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map(
                            (status) => (
                              <button
                                key={status}
                                type="button"
                                aria-pressed={marks[en.student_id] === status}
                                onClick={() =>
                                  setMarks((m) => ({ ...m, [en.student_id]: status }))
                                }
                                className={`min-h-12 rounded-lg px-2.5 text-xs font-semibold transition sm:px-3 ${
                                  marks[en.student_id] === status
                                    ? status === 'present'
                                      ? 'bg-green-600 text-white'
                                      : status === 'absent'
                                        ? 'bg-red-600 text-white'
                                        : 'bg-amber-500 text-white'
                                    : 'bg-surface-muted text-muted hover:bg-surface-muted'
                                }`}
                              >
                                {STATUS_LABELS[status]}
                              </button>
                            ),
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
          {records && records.items.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableStatus}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.attendanceCorrectBtn}</th>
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
                          {formatDate(r.session_date, lang)}
                        </td>
                        <td className="px-4 py-3 text-muted">{STATUS_LABELS[r.status]}</td>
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
                </table>
              </div>
              <Pagination page={recPage} perPage={20} total={records.total} onPage={setRecPage} />
            </>
          ) : (
            <EmptyState message={t.empty} />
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
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.statusPresent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.statusAbsent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.statusLate}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.total}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableRate}</th>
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
