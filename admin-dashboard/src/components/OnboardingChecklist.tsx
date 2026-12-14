import { Link } from 'react-router-dom'
import { CheckCircle2, Circle } from 'lucide-react'
import { fmt, useLang, type Strings } from '../lib/i18n'
import type { HubOnboarding } from '../lib/teacherHub'
import { Card } from './ui'

/** Backend step key -> label + the page where the step is done. */
const STEP_META: Record<string, { label: keyof Strings; to: string }> = {
  create_group: { label: 'onboardingStepCreateGroup', to: '/groups' },
  add_student: { label: 'onboardingStepAddStudent', to: '/students' },
  record_attendance: { label: 'onboardingStepRecordAttendance', to: '/attendance' },
  create_fee: { label: 'onboardingStepCreateFee', to: '/finance' },
  assign_homework: { label: 'onboardingStepAssignHomework', to: '/homework' },
  share_invite_link: { label: 'onboardingStepShareInvite', to: '/students' },
}

/**
 * First-run checklist for a brand-new teacher (pilot readiness).
 * The backend derives every step from real rows (GET /teacher/hub
 * `onboarding`), so this never shows fake progress. Hidden once
 * complete, and hidden on old payloads without the field.
 */
export function OnboardingChecklist({
  onboarding,
}: {
  onboarding?: HubOnboarding | null
}) {
  const { t } = useLang()
  if (!onboarding || onboarding.is_complete) return null
  const steps = onboarding.steps.filter((s) => STEP_META[s.key])
  if (steps.length === 0) return null
  return (
    <Card className="mt-6 p-5">
      <h2 className="font-bold text-text">{t.onboardingTitle}</h2>
      <p className="mt-1 text-sm text-muted">
        {fmt(t.onboardingProgress, {
          done: onboarding.completed,
          total: onboarding.total,
        })}
      </p>
      <ol className="mt-3 space-y-1">
        {steps.map((step) => {
          const meta = STEP_META[step.key]
          const label = t[meta.label] as string
          return (
            <li key={step.key}>
              {step.done ? (
                <span className="flex min-h-12 items-center gap-2 text-muted">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
                  <span className="line-through">{label}</span>
                </span>
              ) : (
                <Link
                  to={meta.to}
                  className="flex min-h-12 items-center gap-2 font-medium text-text underline-offset-4 hover:underline"
                  aria-current={onboarding.next_step === step.key ? 'step' : undefined}
                >
                  <Circle className="h-5 w-5 shrink-0" aria-hidden />
                  <span>{label}</span>
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
