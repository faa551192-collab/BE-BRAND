/**
 * Phase 21B helpers — the shareable parent report.
 *
 * The report is shared as a MANUAL wa.me link only (the Phase 13
 * rule: WhatsApp is never an automatic notification channel). The
 * text is a short Arabic summary; the full grade card is the
 * printable view in the Reports page (window.print, same
 * `.print-sheet` pattern as the receipt / group sheet).
 */
import type { StringsSubset } from './i18n'

export interface ParentReportTextParams {
  studentName: string
  attendancePct: number | null
  averagePct: number | null
  balanceText: string
  /** Phase 22B: the message goes out under the org's own name
   *  (the {org} slot in the template); the neutral fallback name
   *  when unknown — never the platform brand (Dec 14 leak fix). */
  orgName?: string
}

/** One short line the parent can read at a glance in WhatsApp. */
export function buildParentReportText(
  params: ParentReportTextParams,
  t: StringsSubset<'parentReportMsg' | 'orgFallbackName'>,
): string {
  const attendance =
    params.attendancePct === null ? '—' : String(params.attendancePct)
  const average =
    params.averagePct === null ? '—' : String(params.averagePct)
  return t.parentReportMsg
    .replace('{name}', params.studentName)
    .replace('{attendance}', attendance)
    .replace('{average}', average)
    .replace('{balance}', params.balanceText)
    .replace('{org}', params.orgName ?? t.orgFallbackName)
}
