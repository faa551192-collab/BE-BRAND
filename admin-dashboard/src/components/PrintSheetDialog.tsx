/**
 * Printable group sheet (Phase 18) — GET /teacher/groups/{id}/print-sheet
 * rendered as a clean table: students (name + code), the last 8 session
 * dates with each student's status, and the group's exams with marks.
 * The Print button calls window.print(); the @media print rules in
 * index.css hide everything except this sheet.
 */
import { useCallback, useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, EmptyState, EnumLabel, ErrorBox, Spinner } from './ui'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { getPrintSheet, type PrintSheet } from '../lib/teacherHub'

const STATUS_MARK: Record<string, string> = {
  present: '✓',
  absent: '✗',
  late: '◷',
}

export default function PrintSheetDialog({
  orgId,
  groupId,
  groupName,
  onClose,
}: {
  orgId: string
  groupId: string
  groupName: string
  onClose: () => void
}) {
  const { t } = useLang()
  const [sheet, setSheet] = useState<PrintSheet | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setSheet(await getPrintSheet(orgId, groupId))
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupId, t])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {t.printSheetTitle} — {groupName}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : sheet ? (
          <>
            <div className="print-sheet mb-4">
              <h2 className="mb-1 text-lg font-bold text-text">
                {sheet.group.name} · <EnumLabel kind="grade" value={sheet.group.grade_level} />
              </h2>
              <p className="mb-3 text-sm text-muted">
                {t.statusPresent}: ✓ · {t.statusAbsent}: ✗ · {t.statusLate}: ◷
              </p>
              {sheet.students.length === 0 ? (
                <EmptyState />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b-2 border-border text-start">
                        <th scope="col" className="px-2 py-2 text-start font-semibold text-text">
                          {t.tableStudent}
                        </th>
                        <th scope="col" className="px-2 py-2 text-start font-semibold text-text">
                          {t.studentCodeLabel}
                        </th>
                        {sheet.session_dates.map((d) => (
                          <th scope="col" key={d} className="px-2 py-2 text-center font-semibold text-text ltr" dir="ltr">
                            {d.slice(5)}
                          </th>
                        ))}
                        {sheet.exams.map((ex) => (
                          <th scope="col" key={ex.exam_id} className="px-2 py-2 text-center font-semibold text-text">
                            {ex.title} ({ex.total_marks})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.students.map((s) => (
                        <tr key={s.student_id} className="border-b border-border">
                          <td className="px-2 py-2 font-medium text-text">{s.full_name}</td>
                          <td className="px-2 py-2 text-muted ltr" dir="ltr">
                            {s.code ?? '—'}
                          </td>
                          {sheet.session_dates.map((d) => (
                            <td key={d} className="px-2 py-2 text-center text-text">
                              {STATUS_MARK[sheet.attendance[s.student_id]?.[d] ?? ''] ?? '—'}
                            </td>
                          ))}
                          {sheet.exams.map((ex) => (
                            <td key={ex.exam_id} className="px-2 py-2 text-center text-text ltr" dir="ltr">
                              {ex.marks[s.student_id] ?? '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> {t.printBtn}
              </Button>
            </div>
          </>
        ) : (
          <EmptyState />
        )}
      </DialogContent>
    </Dialog>
  )
}
