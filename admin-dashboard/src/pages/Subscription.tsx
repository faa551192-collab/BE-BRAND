import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import type { OrgPricing, Subscription, UsageEntry } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Spinner,
  Stat,
} from '../components/ui'

const STATUS_LABEL: Record<string, string> = {
  trial: 'statusTrial',
  active: 'statusActive',
  past_due: 'statusPastDue',
  suspended: 'statusSuspended',
  cancelled: 'statusCancelled',
}

// Usage dimensions reuse the nav keys (students/groups/teachers/
// lessons) so they follow the language toggle; an unknown dimension
// falls back to its raw key.
const USAGE_LABELS: Record<string, string> = {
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
        <span className="text-muted ltr" dir="ltr">
          {entry.used} / {entry.limit === null ? '∞' : entry.limit}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={`h-full rounded-full ${pct !== null && pct >= 100 ? 'bg-rose-500' : 'bg-accent'}`}
          style={{ width: pct === null ? '8%' : `${pct}%` }}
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
  const [sub, setSub] = useState<Subscription | null>(null)
  const [pricing, setPricing] = useState<OrgPricing | null>(null)
  // Draft override prices in EGP, one per grade; '' = use the default.
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [pricingError, setPricingError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId
  const currency = lang === 'ar' ? 'ج.م' : 'EGP'

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        const data = await api<Subscription>(`/organizations/${orgId}/subscription`)
        if (!cancelled) setSub(data)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t.unknownError)
      } finally {
        if (!cancelled) setLoading(false)
      }
      // Pricing is a separate, OWNER/ADMIN-only read: a failure here
      // (e.g. a role that may see the subscription but not prices)
      // hides the pricing section instead of breaking the page.
      try {
        const data = await api<OrgPricing>(`/organizations/${orgId}/pricing`)
        if (cancelled) return
        setPricing(data)
        setDraft(
          Object.fromEntries(
            Object.entries(data.prices).map(([grade, price]) => [
              grade,
              price.override_piasters === null
                ? ''
                : String(price.override_piasters / 100),
            ]),
          ),
        )
      } catch {
        if (!cancelled) setPricing(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [orgId])

  async function savePricing() {
    if (!orgId || !pricing) return
    setSaving(true)
    setSaved(false)
    setPricingError(null)
    try {
      // Only the grades whose draft differs from the stored override
      // are sent; an empty draft clears that grade back to default.
      const body: Record<string, number | null> = {}
      for (const [grade, price] of Object.entries(pricing.prices)) {
        const raw = (draft[grade] ?? '').trim()
        const current =
          price.override_piasters === null ? '' : String(price.override_piasters / 100)
        if (raw === current) continue
        if (raw === '') {
          body[`price_${grade}_piasters`] = null
        } else {
          const egp = Number(raw)
          if (!Number.isFinite(egp) || egp <= 0) {
            throw new Error(t.invalidPrice)
          }
          body[`price_${grade}_piasters`] = Math.round(egp * 100)
        }
      }
      if (Object.keys(body).length === 0) {
        setSaved(true)
        return
      }
      const data = await api<OrgPricing>(`/organizations/${orgId}/pricing`, {
        method: 'PATCH',
        body,
      })
      setPricing(data)
      setDraft(
        Object.fromEntries(
          Object.entries(data.prices).map(([grade, price]) => [
            grade,
            price.override_piasters === null
              ? ''
              : String(price.override_piasters / 100),
          ]),
        ),
      )
      setSaved(true)
    } catch (err) {
      setPricingError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.mySubscription} subtitle={t.noOrganization} />
  }
  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />
  if (!sub) return <EmptyState />

  const statusKey = STATUS_LABEL[sub.effective_status] ?? 'statusTrial'
  const statusLabel = t[statusKey] ?? sub.effective_status
  // Phase 17 Step 1: a grade plan shows its grade (e.g. أولى إعدادي)
  // under the plan name; an org-wide plan shows its slug as before.
  const planGrade =
    sub.plan_grade_level === 'prep1'
      ? t.gradePrep1
      : sub.plan_grade_level === 'prep2'
        ? t.gradePrep2
        : sub.plan_grade_level === 'prep3'
          ? t.gradePrep3
          : undefined

  return (
    <div>
      <PageHeader title={t.mySubscription} subtitle={t.renewHint} />

      {sub.effective_status === 'past_due' && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {t.pastDueWarning}
        </div>
      )}
      {['suspended', 'cancelled'].includes(sub.effective_status) && (
        <div className="mb-4 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
          {t.suspendedWarning}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t.currentPlan} value={sub.plan_name} sub={planGrade} />
        <Stat label={t.orgStatus} value={statusLabel} />
        <Stat
          label={t.trialDaysLeft}
          value={sub.trial_days_left === null ? '—' : String(sub.trial_days_left)}
          sub={sub.trial_ends_at ? formatDate(sub.trial_ends_at, lang) : undefined}
        />
        <Stat
          label={t.provider}
          value={
            sub.provider === 'manual'
              ? t.providerManual
              : sub.provider === 'paymob'
                ? t.providerPaymob
                : sub.provider
          }
        />
      </div>

      <Card className="mt-6 p-5">
        <h2 className="mb-4 font-bold text-text">{t.usage}</h2>
        <div className="space-y-4">
          {Object.entries(sub.usage).map(([dimension, entry]) => (
            <UsageBar
              key={dimension}
              label={t[USAGE_LABELS[dimension]] ?? dimension}
              entry={entry}
            />
          ))}
        </div>
      </Card>

      {pricing && (
        <Card className="mt-6 p-5">
          <h2 className="font-bold text-text">{t.orgPricing}</h2>
          <p className="mt-1 text-sm text-muted">{t.pricingHint}</p>
          <div className="mt-4 space-y-4">
            {(['prep1', 'prep2', 'prep3'] as const).map((grade) => {
              const price = pricing.prices[grade]
              if (!price) return null
              const gradeLabel =
                grade === 'prep1' ? t.gradePrep1 : grade === 'prep2' ? t.gradePrep2 : t.gradePrep3
              const isCustom = price.source === 'org_override'
              return (
                <div key={grade} className="flex flex-wrap items-end gap-3">
                  <div className="min-w-32 flex-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium text-text">{gradeLabel}</span>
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
                      <span className="ltr" dir="ltr">
                        {price.effective_piasters / 100} {currency}
                      </span>{' '}
                      {t.pricingPerMonth}
                    </div>
                  </div>
                  <div className="w-36">
                    <Field label={`${gradeLabel} (${currency})`}>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        inputMode="decimal"
                        dir="ltr"
                        className="ltr text-start"
                        aria-label={`${gradeLabel} (${currency})`}
                        placeholder={String(price.effective_piasters / 100)}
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
          {saved && <p className="mt-3 text-sm font-medium text-accent">{t.pricingSaved}</p>}
          <Button className="mt-4" onClick={savePricing} disabled={saving}>
            {t.savePricing}
          </Button>
        </Card>
      )}
    </div>
  )
}
