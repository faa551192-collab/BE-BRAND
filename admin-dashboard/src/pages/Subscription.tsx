import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, gradeLabel, paymentMethodLabel, planNameLabel, subscriptionStatusLabel, useLang, type TranslationKey } from '../lib/i18n'
import { egpToPiasters, formatDate, formatMoney, formatPercent, piastersToEgp } from '../lib/format'
import {
  useOrgPricing,
  useOrgSubscription,
  useSaveOrgPricing,
} from '../lib/queries-admin'
import type { OrgPricing, UsageEntry } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Skeleton,
  SkeletonRows,
  Stat,
} from '../components/ui'

// Usage dimensions reuse the nav keys (students/groups/teachers/
// lessons) so they follow the language toggle; an unknown dimension
// renders as a dash, never its raw Latin key.
const USAGE_LABELS: Record<string, TranslationKey> = {
  students: 'students',
  groups: 'groups',
  teachers: 'totalTeachers',
  video_lessons: 'lessons',
}

function UsageBar({ label, entry }: { label: string; entry: UsageEntry }) {
  const pct =
    entry.limit === null ? null : Math.min(100, Math.round((entry.used / entry.limit) * 100))
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-text">{label}</span>
        <span className="text-muted">
          <bdi dir="ltr">{entry.used} / {entry.limit === null ? '∞' : entry.limit}</bdi>
          {entry.limit !== null && entry.limit > 0 && <> · <bdi>{formatPercent(entry.used / entry.limit)}</bdi></>}
        </span>
      </div>
      <div className="bb-progress mt-2">
        <i
          style={{
            width: pct === null ? '8%' : `${pct}%`,
            ...(pct !== null && pct >= 100 ? { background: 'var(--danger)' } : {}),
          }}
        />
      </div>
    </div>
  )
}

/** Phase 14: the org's own subscription page (OWNER/ADMIN). Reads the
 * real subscription from the backend — plan, effective status, trial
 * countdown, usage against plan limits — and shows the past-due /
 * suspended warnings the backend enforces. Plan changes are done by
 * the platform admin (see the Platform page); this page never invents
 * a price or a checkout.
 *
 * Phase 17 Step 1b: the same page also shows and edits the org's OWN
 * per-grade student prices (GET/PATCH /organizations/{id}/pricing).
 * A price left blank means "platform default" (130 EGP Prep 1/2,
 * 150 EGP Prep 3); a filled price is the org's own custom price and
 * is what new fees without an amount are derived from. */
export default function Subscription() {
  const { t, lang } = useLang()
  const { org } = useAuth()
  const orgId = org?.organizationId
  const currency = lang === 'ar' ? 'ج.م' : 'EGP'

  // Per-section queries: subscription gates the page; pricing is a
  // separate OWNER/ADMIN-only read whose failure hides only the
  // pricing card (exactly the old behaviour).
  const subQ = useOrgSubscription(orgId)
  const pricingQ = useOrgPricing(orgId)
  const savePricingM = useSaveOrgPricing(orgId)
  const sub = subQ.data ?? null
  const pricing: OrgPricing | null = pricingQ.isError ? null : (pricingQ.data ?? null)
  // Draft override prices in EGP, one per grade; '' = use the default.
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [pricingError, setPricingError] = useState<string | null>(null)
  const saving = savePricingM.isPending

  // Seed the draft from the stored overrides whenever fresh pricing
  // arrives (first load + after a save invalidates the query).
  useEffect(() => {
    if (!pricing) return
    setDraft(
      Object.fromEntries(
        Object.entries(pricing.prices).map(([grade, price]) => [
          grade,
          price.override_piasters === null
            ? ''
            : String(piastersToEgp(price.override_piasters)),
        ]),
      ),
    )
  }, [pricing])

  async function savePricing() {
    if (!orgId || !pricing || saving) return
    setPricingError(null)
    try {
      // Only the grades whose draft differs from the stored override
      // are sent; an empty draft clears that grade back to default.
      const body: Record<string, number | null> = {}
      for (const [grade, price] of Object.entries(pricing.prices)) {
        const raw = (draft[grade] ?? '').trim()
        const current =
          price.override_piasters === null ? '' : String(piastersToEgp(price.override_piasters))
        if (raw === current) continue
        if (raw === '') {
          body[`price_${grade}_piasters`] = null
        } else {
          const egp = Number(raw)
          if (!Number.isFinite(egp) || egp <= 0) {
            throw new Error(t.invalidPrice)
          }
          body[`price_${grade}_piasters`] = egpToPiasters(egp)
        }
      }
      if (Object.keys(body).length > 0) {
        await savePricingM.mutateAsync(body)
      }
      toast.success(t.pricingSaved)
    } catch (err) {
      setPricingError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.mySubscription} subtitle={t.noOrganization} />
  }
  if (subQ.isPending)
    return (
      <div>
        <PageHeader title={t.mySubscription} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <div className="mt-6">
          <SkeletonRows rows={3} />
        </div>
      </div>
    )
  if (subQ.isError) return <ErrorBox message={subQ.error instanceof Error ? apiErrorLabel(t, subQ.error.message) : t.unknownError} onRetry={() => void subQ.refetch()} />
  if (!sub) return <EmptyState />

  const statusLabel = subscriptionStatusLabel(t, sub.effective_status)
  const planGrade = sub.plan_grade_level ? gradeLabel(t, sub.plan_grade_level) : undefined
  // Period countdown for paid subscriptions (trial uses the
  // backend's own trial_days_left). Renewal has no self-serve
  // checkout endpoint yet — platform admin renews — so the renew
  // card below is honest guidance, never a fake pay button.
  const periodDaysLeft = sub.current_period_end
    ? Math.ceil(
        (new Date(sub.current_period_end).getTime() - Date.now()) / 86_400_000,
      )
    : null
  const renewUrgent =
    ['past_due', 'suspended', 'cancelled'].includes(sub.effective_status) ||
    (sub.trial_days_left !== null && sub.trial_days_left <= 7) ||
    (periodDaysLeft !== null && periodDaysLeft <= 7)

  return (
    <div>
      <PageHeader title={t.mySubscription} subtitle={t.renewHint} />

      {sub.effective_status === 'past_due' && (
        <div className="mb-4 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
          {t.pastDueWarning}
        </div>
      )}
      {['suspended', 'cancelled'].includes(sub.effective_status) && (
        <div className="mb-4 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-text">
          {t.suspendedWarning}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t.currentPlan} value={planNameLabel(t, sub.plan_name)} sub={planGrade} />
        <Stat label={t.orgStatus} value={statusLabel} />
        {sub.trial_days_left !== null ? (
          <Stat
            label={t.trialDaysLeft}
            value={String(sub.trial_days_left)}
            sub={sub.trial_ends_at ? formatDate(sub.trial_ends_at, lang) : undefined}
          />
        ) : (
          <Stat
            label={t.subPeriodEnds}
            value={
              sub.current_period_end
                ? formatDate(sub.current_period_end, lang)
                : '—'
            }
            sub={
              periodDaysLeft !== null && periodDaysLeft >= 0
                ? fmt(t.subDaysLeft, { days: periodDaysLeft })
                : undefined
            }
          />
        )}
        <Stat
          label={t.provider}
          value={
            sub.provider === 'paymob' ? t.providerPaymob : paymentMethodLabel(t, sub.provider)
          }
        />
      </div>

      <Card
        className={`mt-6 p-5 ${renewUrgent ? 'border-warning/40 bg-warning-soft' : ''}`}
      >
        <h2 className="font-bold text-text">{t.subRenewTitle}</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          {renewUrgent ? t.subRenewUrgentBody : t.subRenewBody}
        </p>
        {(sub.current_period_end || sub.trial_ends_at) && (
          <p className="mt-2 text-sm font-semibold text-text">
            {t.subPeriodEnds}:{' '}
            <bdi>
              {formatDate(
                (sub.current_period_end ?? sub.trial_ends_at) as string,
                lang,
              )}
            </bdi>
            {periodDaysLeft !== null && periodDaysLeft >= 0 && (
              <> · {fmt(t.subDaysLeft, { days: periodDaysLeft })}</>
            )}
          </p>
        )}
      </Card>

      <Card className="mt-6 p-5">
        <h2 className="mb-4 font-bold text-text">{t.usage}</h2>
        <div className="space-y-4">
          {Object.keys(sub.usage).length === 0 && <EmptyState message={t.empty} />}
          {Object.entries(sub.usage).map(([dimension, entry]) => (
            <UsageBar
              key={dimension}
              label={USAGE_LABELS[dimension] ? t[USAGE_LABELS[dimension]] : '—'}
              entry={entry}
            />
          ))}
        </div>
      </Card>

      {pricingQ.isPending && (
        <Card className="mt-6 p-5" aria-busy="true">
          <Skeleton className="h-6 w-40" />
          <div className="mt-4">
            <SkeletonRows rows={3} />
          </div>
        </Card>
      )}
      {pricing && (
        <Card className="mt-6 p-5">
          <h2 className="font-bold text-text">{t.orgPricing}</h2>
          <p className="mt-1 text-sm text-muted">{t.pricingHint}</p>
          <div className="mt-4 space-y-4">
            {(['prep1', 'prep2', 'prep3'] as const).map((grade) => {
              const price = pricing.prices[grade]
              if (!price) return null
              const gradeText = gradeLabel(t, grade)
              const isCustom = price.source === 'org_override'
              return (
                <div key={grade} className="flex flex-wrap items-end gap-3">
                  <div className="min-w-32 flex-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium text-text">{gradeText}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          isCustom
                            ? 'bg-accent/10 text-accent'
                            : 'bg-surface-muted text-muted'
                        }`}
                      >
                        {isCustom ? t.priceCustom : t.priceDefault}
                      </span>
                    </div>
                    <div className="mt-0.5 text-sm text-muted">
                      <bdi>{formatMoney(price.effective_piasters, lang)}</bdi>{' '}
                      {t.pricingPerMonth}
                    </div>
                  </div>
                  <div className="w-36">
                    <Field label={`${gradeText} (${currency})`}>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        inputMode="decimal"
                        dir="ltr"
                        className="ltr text-start"
                        aria-label={`${gradeText} (${currency})`}
                        placeholder={String(piastersToEgp(price.effective_piasters))}
                        value={draft[grade] ?? ''}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, [grade]: e.target.value }))
                        }
                      />
                    </Field>
                  </div>
                </div>
              )
            })}
          </div>
          {pricingError && <ErrorBox message={pricingError} />}
          <Button className="mt-4" onClick={savePricing} disabled={saving}>
            {t.savePricing}
          </Button>
        </Card>
      )}
    </div>
  )
}
