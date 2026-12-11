/**
 * Printable student grade card (Phase 21B) — the Reports page's
 * "grade report card per student" and the shareable parent report
 * in one dialog.
 *
 * Printable: the card itself carries `.print-sheet`, so
 * window.print() prints only the card (same pattern as the receipt
 * and the group sheet). No PDF library: the browser's print-to-PDF
 * is the PDF. Shareable: a MANUAL wa.me link to the parent with a
 * short summary as prefilled text — WhatsApp is never an automatic
 * notification channel (Phase 13 rule), the teacher taps to send.
 */
import { MessageCircle, Printer } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button } from './ui'
import { fmt, useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { formatEgp, type StudentReport } from '../lib/types'
import { buildParentReportText } from '../lib/phase21b'
import { whatsappUrl } from '../lib/whatsapp'
import {
  identityFromOrg,
  useOrgIdentity,
} from '../lib/whiteLabel'
import { OrgBrandHeader, OrgSignature } from './OrgBrandHeader'

function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

export default function StudentReportPrintDialog({
  report,
  orgId,
  onClose,
}: {
  report: StudentReport
  orgId: string
  onClose: () => void
}) {
  const { t, lang } = useLang()
  // Phase 22B: the card wears the org's own identity (logo, name,
  // colors) and the teacher's signature — loaded from the org row.
  const { data: org } = useOrgIdentity(orgId)
  const identity = identityFromOrg(org)
  const a = report.attendance
  const g = report.grades
  const feeStatus =
    !report.finance
      ? null
      : report.finance.total_outstanding > 0
        ? fmt(t.feeRemainingShort, {
            amount: formatEgp(report.finance.total_outstanding, lang),
          })
        : t.statusPaid

  const waUrl = whatsappUrl(
    report.student.parent_phone,
    // Phase 22B: the manual WhatsApp message carries the org name
    // (the {org} slot), so the parent sees whose report it is.
    // Still manual only — nothing is ever auto-sent.
    buildParentReportText(
      {
        studentName: report.student.full_name,
        attendancePct: a.rate === null ? null : Math.round(a.rate * 100),
        averagePct: g.average_percentage,
        balanceText: report.finance
          ? formatEgp(report.finance.total_outstanding, lang)
          : '—',
        orgName: identity?.name ?? undefined,
      },
      t,
    ),
  )

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.gradeCardTitle}</DialogTitle>
        </DialogHeader>
        <div className="print-sheet rounded-xl border border-border p-5">
          <OrgBrandHeader
            identity={identity}
            subtitle={`${t.gradeCardTitle} · ${formatDate(new Date().toISOString().slice(0, 10), lang)}`}
          />
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">{t.studentReport}</dt>
              <dd className="font-bold text-text">{report.student.full_name}</dd>
            </div>
            {report.student.code && (
              <div className="flex justify-between">
                <dt className="text-muted">{t.studentCodeLabel}</dt>
                <dd className="font-medium text-text ltr" dir="ltr">
                  #{report.student.code}
                </dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted">{t.groups}</dt>
              <dd className="font-medium text-text">
                {report.groups.map((gr) => gr.name).join(t.listSeparator) || '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{t.attendanceLabel}</dt>
              <dd className="font-medium text-text ltr" dir="ltr">
                {pct(a.rate)} ({a.present}/{a.total})
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{t.averageLabel}</dt>
              <dd className="font-medium text-text ltr" dir="ltr">
                {g.average_percentage === null ? '—' : `${g.average_percentage}%`}
              </dd>
            </div>
            {feeStatus && (
              <div className="flex justify-between">
                <dt className="text-muted">{t.myFees}</dt>
                <dd className="font-medium text-text">{feeStatus}</dd>
              </div>
            )}
          </dl>
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="mb-2 text-sm font-semibold text-text">{t.gradesDetail}</h3>
            {g.exams.length === 0 ? (
              <p className="text-sm text-faint">{t.empty}</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {g.exams.map((e) => (
                  <li key={e.exam_id} className="flex items-center justify-between">
                    <span className="text-text">
                      {e.title}
                      {e.exam_date ? ` · ${e.exam_date}` : ''}
                    </span>
                    <span className="font-bold text-text ltr" dir="ltr">
                      {e.marks} / {e.total_marks}
                      {e.percentage !== null ? ` · ${e.percentage}%` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <OrgSignature identity={identity} label={t.orgGradeCardSignature} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> {t.printBtn}
          </Button>
          {waUrl ? (
            <a href={waUrl} target="_blank" rel="noreferrer">
              <Button variant="secondary" type="button">
                <MessageCircle className="h-4 w-4" /> {t.shareParentReport}
              </Button>
            </a>
          ) : (
            <span className="self-center text-sm text-faint">{t.noParentPhone}</span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
