/**
 * Phase 22C (Small UX batch): a phone number that taps to call.
 * The displayed number stays exactly as stored; the href uses the
 * normalized ASCII digits (`telHref` in lib/studentForm.ts). Renders
 * an em dash when there is no number. Stops propagation so a tap
 * inside a clickable table row dials instead of opening the row.
 */
import type { MouseEvent } from 'react'
import { telHref } from '../lib/studentForm'

export default function PhoneLink({ value }: { value: string | null | undefined }) {
  if (!value) return <>—</>
  const href = telHref(value)
  if (!href) return <span dir="ltr">{value}</span>
  return (
    <a
      href={href}
      dir="ltr"
      className="ltr inline-flex min-h-11 items-center font-medium text-text underline-offset-4 hover:underline"
      onClick={(e: MouseEvent) => e.stopPropagation()}
    >
      {value}
    </a>
  )
}
