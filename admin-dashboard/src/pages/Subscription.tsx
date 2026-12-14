import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, gradeLabel, paymentMethodLabel, planNameLabel, subscriptionStatusLabel, useLang, type TranslationKey } from '../lib/i18n'
import { egpToPiasters, formatDate, formatMoney, formatPercent, piastersToEgp } from '../lib/format'
import {
  adminKeys,
  useCreateSubscriptionInvoice,
  useInvoicePaymentMethods,
  usePlanCatalogue,
  useOrgPricing,
  useOrgSubscription,
  useOrgSubscriptionInvoices,
  useSaveOrgPricing,
  useSubmitInvoicePaymentClaim,
} from '../lib/queries-admin'
import type {
  InvoiceClaim,
  PaymentMethodKind,
  SubscriptionInvoice,
} from '../lib/vodafoneCash'
import {
  PaymentMethodClaimForm,
  paymentMethodKindLabel,
} from '../components/VodafoneCash'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import type { OrgPricing, UsageEntry } from '../lib/types'
import { WhatsAppAddonCard } from '../components/WhatsAppAddonCard'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Spinner,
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
  assistants: 'usageAssistants',
  storage_mb: 'usageStorage',
  whatsapp_messages: 'usageWhatsappMessages',
}

const CYCLES = ['monthly', 'term', 'school_year'] as const

function UsageBar({ label, entry }: { label: string; entry: UsageEntry }) {
  const pct =
    entry.limit === null
      ? null
      : entry.limit <= 0
        ? entry.used > 0
          ? 100
          : 0
        : Math.min(100, Math.round((entry.used / entry.limit) * 100))
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <span className="min-w-0 break-words font-medium text-text">{label}</span>
        <span className="shrink-0 text-muted">
          <bdi dir="ltr">{entry.used} / {entry.limit === null ? '∞' : entry.limit}</bdi>
          {entry.limit !== null && entry.limit > 0 && <> · <bdi>{formatPercent(entry.used / entry.limit)}</bdi></>}
        </span>
      </div>
      <div
        className="bb-progress mt-2"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
        aria-valuetext={`${entry.used} / ${entry.limit === null ? '∞' : entry.limit}`}
      >
        <i
          aria-hidden="true"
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
 * the platform admin (see the Platform page); renewal invoices are
 * paid here by Vodafone Cash / InstaPay claim (Dec 13) — this page
 * never invents a price or a card checkout.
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
  // separate OWNER/ADMIN-only read whose failure shows an error +
  // retry in the pricing card's place, never a silent gap.
  const queryClient = useQueryClient()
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
  // backend's own trial_days_left). Renewal is paid against a
  // subscription invoice by Vodafone Cash / InstaPay (invoices
  // section below, Dec 13) — never a card checkout.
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
          value={paymentMethodLabel(t, sub.provider)}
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

      {/* Manual wa.me free; automation optional paid add-on —
          buying drops its invoice into the list below. */}
      <div className="mt-6">
        <WhatsAppAddonCard
          orgId={orgId}
          onInvoiceReady={() =>
            void queryClient.invalidateQueries({
              queryKey: adminKeys.orgInvoices(orgId),
            })
          }
        />
      </div>

      <PlanCatalogueSection orgId={orgId} currentSlug={sub.plan_slug} />

      <SubscriptionInvoicesSection orgId={orgId} />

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
      {pricingQ.isError && (
        <Card className="mt-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.orgPricing}</h2>
          <ErrorBox
            message={
              pricingQ.error instanceof Error
                ? apiErrorLabel(t, pricingQ.error.message)
                : t.unknownError
            }
            onRetry={() => void pricingQ.refetch()}
          />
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
                  <div className="w-36 max-w-full">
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

/** Invoice status → label. Unknown statuses render a dash, never
 *  their raw backend code. */
function invoiceStatusLabel(
  t: ReturnType<typeof useLang>['t'],
  status: string,
): string {
  switch (status) {
    case 'paid':
      return t.statusPaid
    case 'open':
    case 'pending':
    case 'unpaid':
    case 'due':
      return t.subInvoiceOpen
    case 'overdue':
      return t.subInvoiceOverdue
    case 'void':
    case 'cancelled':
    case 'canceled':
      return t.subInvoiceVoid
    default:
      return '—'
  }
}

function invoiceIsPayable(invoice: SubscriptionInvoice): boolean {
  if (!['open', 'pending', 'unpaid', 'due', 'overdue'].includes(invoice.status))
    return false
  // A claim already awaiting platform confirmation blocks a second
  // submission; a rejected claim may be retried.
  return invoice.claim_status !== 'pending_confirmation' &&
    invoice.claim_status !== 'pending'
}

function claimStatusText(
  t: ReturnType<typeof useLang>['t'],
  status: string | null,
): string {
  return status === 'pending_confirmation' || status === 'pending'
    ? t.vcStatusPending
    : status === 'confirmed'
      ? t.vcStatusConfirmed
      : t.vcStatusRejected
}

/** Approved plans (Dec 14): Silver 399 / Gold 699 / Platinum
 *  1299, term 4x, school year 8x. Choosing a plan creates its
 *  invoice below; activation waits for platform confirmation.
 *  Included WhatsApp messages need the paid automation add-on;
 *  large storage is honestly marked not-sellable until R2. */
function PlanCatalogueSection({
  orgId,
  currentSlug,
}: {
  orgId: string
  currentSlug: string
}) {
  const { t, lang } = useLang()
  const catalogueQ = usePlanCatalogue(orgId)
  const createM = useCreateSubscriptionInvoice(orgId)
  const [cycle, setCycle] = useState<string>('monthly')
  const [error, setError] = useState<string | null>(null)
  const plans = Array.isArray(catalogueQ.data) ? catalogueQ.data : []
  const cycleLabel = (c: string) =>
    c === 'term'
      ? t.cycleTerm
      : c === 'school_year'
        ? t.cycleSchoolYear
        : t.cycleMonthly

  const choose = async (planId: string) => {
    setError(null)
    try {
      await createM.mutateAsync({ planId, billingCycle: cycle })
      toast.success(t.planInvoiceReady)
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
  }

  return (
    <Card className="mt-6 p-5">
      <h2 className="font-bold text-text">{t.planCatalogueTitle}</h2>
      <p className="mt-1 text-sm leading-6 text-muted">
        {t.planCatalogueHint}
      </p>
      <div className="mt-4 flex flex-wrap gap-2" role="group">
        {CYCLES.map((c) => (
          <Button
            key={c}
            type="button"
            className={`min-h-12 ${cycle === c ? '' : 'opacity-60'}`}
            aria-pressed={cycle === c}
            onClick={() => setCycle(c)}
          >
            {cycleLabel(c)}
          </Button>
        ))}
      </div>
      {error && <ErrorBox message={error} />}
      <div className="mt-4">
        {catalogueQ.isPending && <SkeletonRows rows={3} />}
        {catalogueQ.isError && (
          <ErrorBox
            message={
              catalogueQ.error instanceof Error
                ? apiErrorLabel(t, catalogueQ.error.message)
                : t.unknownError
            }
            onRetry={() => void catalogueQ.refetch()}
          />
        )}
        {!catalogueQ.isPending && !catalogueQ.isError && plans.length === 0 && (
          <EmptyState message={t.empty} />
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((plan) => {
            const price = plan.cycles[cycle]?.amount_piasters
            const features: string[] = [
              `${plan.max_students ?? t.planUnlimited} ${t.planStudentsIncluded}`,
              `${plan.max_assistants ?? t.planUnlimited} ${t.planAssistantsIncluded}`,
              plan.identity_level === 'full'
                ? t.planIdentityFull
                : t.planIdentityBasic,
              ...(plan.reports_enabled ? [t.planReports] : []),
              ...(plan.custom_domain_enabled ? [t.planCustomDomain] : []),
              ...(plan.priority_support ? [t.planPrioritySupport] : []),
              ...(plan.max_storage_mb
                ? [
                    `${t.planStorage}: ${Math.round(plan.max_storage_mb / 1024)} ${t.planStorageUnit}`,
                  ]
                : []),
              ...(plan.included_whatsapp_messages !== null &&
              plan.included_whatsapp_messages !== undefined
                ? [
                    `${plan.included_whatsapp_messages} ${t.planWaIncluded}`,
                  ]
                : []),
              ...(plan.extra_student_price_piasters
                ? [
                    `${t.planExtraStudent}: ${formatMoney(plan.extra_student_price_piasters, lang)}`,
                  ]
                : []),
            ]
            return (
              <div
                key={plan.id}
                className={`rounded-2xl border p-4 ${
                  plan.slug === currentSlug
                    ? 'border-accent bg-accent/5'
                    : 'border-border bg-surface'
                }`}
              >
                <h3 className="font-extrabold text-text">
                  {planNameLabel(t, plan.slug)}
                </h3>
                <p className="mt-1 text-lg font-extrabold text-text">
                  <bdi>
                    {price !== undefined
                      ? formatMoney(price, lang)
                      : formatMoney(plan.price_monthly_piasters, lang)}
                  </bdi>
                  <span className="text-sm font-medium text-muted">
                    {' '}
                    {cycle === 'monthly' ? t.planPerMonth : cycleLabel(cycle)}
                  </span>
                </p>
                <ul className="mt-3 space-y-1 text-sm text-muted">
                  {features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <Button
                  type="button"
                  className="mt-4 min-h-12 w-full"
                  disabled={createM.isPending}
                  onClick={() => void choose(plan.id)}
                >
                  {createM.isPending ? t.planCreatingInvoice : t.planChoose}
                </Button>
              </div>
            )
          })}
        </div>
      </div>
      <p className="mt-4 text-sm leading-6 text-muted">{t.planWaActivation}</p>
      <p className="mt-1 text-sm leading-6 text-warning">{t.planStorageHonest}</p>
    </Card>
  )
}

/** The org's subscription invoices (Dec 13): list, honest claim
 *  states, paid receipt info, and a Vodafone Cash / InstaPay pay
 *  dialog per open invoice. There is no self-serve invoice
 *  creation flow in the frontend — invoices are issued by the
 *  platform and appear here. No card button anywhere. */
function SubscriptionInvoicesSection({ orgId }: { orgId: string }) {
  const { t, lang } = useLang()
  const invoicesQ = useOrgSubscriptionInvoices(orgId)
  const [payInvoice, setPayInvoice] = useState<SubscriptionInvoice | null>(null)
  const invoices = invoicesQ.data ?? []

  return (
    <Card className="mt-6 p-5">
      <h2 className="font-bold text-text">{t.subInvoicesTitle}</h2>
      <p className="mt-1 text-sm leading-6 text-muted">{t.subInvoicesHint}</p>
      <div className="mt-4">
        {invoicesQ.isPending && <SkeletonRows rows={2} />}
        {invoicesQ.isError && (
          <ErrorBox
            message={
              invoicesQ.error instanceof Error
                ? apiErrorLabel(t, invoicesQ.error.message)
                : t.unknownError
            }
            onRetry={() => void invoicesQ.refetch()}
          />
        )}
        {!invoicesQ.isPending && !invoicesQ.isError && invoices.length === 0 && (
          <EmptyState message={t.subInvoicesEmpty} />
        )}
        {invoices.length > 0 && (
          <ul className="divide-y divide-border">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="space-y-1 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="min-w-0 break-all font-bold text-text">
                    {t.subInvoiceNumberLabel}:{' '}
                    <bdi dir="ltr">{invoice.invoice_number ?? '—'}</bdi>
                  </span>
                  <bdi className="font-extrabold text-text">
                    {formatMoney(invoice.amount_piasters, lang)}
                  </bdi>
                  <span className="font-semibold text-muted">
                    {invoice.kind === 'whatsapp_addon'
                      ? t.subInvoiceKindAddon
                      : t.subInvoiceKindSubscription}
                    {' · '}
                    {invoiceStatusLabel(t, invoice.status)}
                  </span>
                  {(invoice.due_date || invoice.created_at) && (
                    <span className="text-muted">
                      <bdi>
                        {formatDate(
                          (invoice.due_date ?? invoice.created_at) as string,
                          lang,
                        )}
                      </bdi>
                    </span>
                  )}
                  {invoiceIsPayable(invoice) && (
                    <Button
                      type="button"
                      className="ms-auto min-h-12"
                      onClick={() => setPayInvoice(invoice)}
                    >
                      {t.subInvoicePay}
                    </Button>
                  )}
                </div>
                {invoice.status === 'paid' && (
                  <p className="break-all text-muted">
                    {t.pmMethodLabel}: {paymentMethodLabel(t, invoice.provider)}
                    {invoice.receipt_number && (
                      <>
                        {' · '}
                        {t.subReceiptNumber}:{' '}
                        <bdi dir="ltr">{invoice.receipt_number}</bdi>
                      </>
                    )}
                  </p>
                )}
                {invoice.status !== 'paid' && invoice.claim_status && (
                  <p className="break-words text-muted">
                    {claimStatusText(t, invoice.claim_status)}
                    {invoice.claim_method && (
                      <>
                        {' · '}
                        {t.pmMethodLabel}:{' '}
                        {paymentMethodKindLabel(t, invoice.claim_method)}
                      </>
                    )}
                    {invoice.claim_reference && (
                      <>
                        {' · '}
                        {t.vcReferenceLabel}:{' '}
                        <bdi dir="ltr">{invoice.claim_reference}</bdi>
                      </>
                    )}
                    {invoice.claim_status === 'rejected' &&
                      invoice.claim_rejection_reason && (
                        <>
                          {' · '}
                          {t.vcRejectionReason}: {invoice.claim_rejection_reason}
                        </>
                      )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <InvoicePayDialog
        orgId={orgId}
        invoice={payInvoice}
        onClose={() => setPayInvoice(null)}
      />
    </Card>
  )
}

/** Pay one subscription invoice to the platform destinations. */
function InvoicePayDialog({
  orgId,
  invoice,
  onClose,
}: {
  orgId: string
  invoice: SubscriptionInvoice | null
  onClose: () => void
}) {
  const { t } = useLang()
  const methodsQ = useInvoicePaymentMethods(orgId, invoice?.id ?? null)
  const submitM = useSubmitInvoicePaymentClaim(orgId)
  const [submitted, setSubmitted] = useState<InvoiceClaim | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setSubmitted(null)
    setError(null)
  }, [invoice?.id])

  const view = methodsQ.data ?? null
  const claim = submitted ?? view?.claim ?? null
  const claimBlocksForm =
    claim !== null && claim.status !== 'rejected'

  const submit = async (
    method: PaymentMethodKind,
    reference: string,
    screenshot: File | null,
  ) => {
    if (!invoice) return
    setError(null)
    try {
      const result = await submitM.mutateAsync({
        invoiceId: invoice.id,
        method,
        reference,
        screenshot,
      })
      // The claim POST response shape isn't pinned in the contract;
      // fall back to the just-submitted values as pending rather
      // than rendering an unknown shape as rejected.
      setSubmitted(
        result && typeof result === 'object' && 'status' in result
          ? result
          : {
              method,
              reference,
              status: 'pending_confirmation',
              rejection_reason: null,
            },
      )
      toast.success(t.pmClaimSubmitted)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  return (
    <Dialog open={invoice !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.subInvoicePayTitle}</DialogTitle>
          <DialogDescription>{t.subInvoicePayDesc}</DialogDescription>
        </DialogHeader>
        {error && <ErrorBox message={error} />}
        {methodsQ.isPending && invoice !== null && <Spinner />}
        {methodsQ.isError && (
          <ErrorBox
            message={
              methodsQ.error instanceof Error
                ? apiErrorLabel(t, methodsQ.error.message)
                : t.unknownError
            }
            onRetry={() => void methodsQ.refetch()}
          />
        )}
        {view && claim && (
          <div className="mb-4 space-y-2 rounded-2xl border border-border bg-surface p-4">
            <p className="font-bold text-text">
              {claimStatusText(t, claim.status)}
            </p>
            <p className="text-sm text-muted">
              {t.pmMethodLabel}: {paymentMethodKindLabel(t, claim.method)}
              {claim.reference && (
                <>
                  {' · '}
                  {t.vcReferenceLabel}: <bdi dir="ltr">{claim.reference}</bdi>
                </>
              )}
            </p>
            {(claim.status === 'pending_confirmation' ||
              claim.status === 'pending') && (
              <p className="text-sm text-muted">{t.subInvoicePendingNote}</p>
            )}
            {claim.status === 'rejected' && (
              <p className="text-sm text-muted">
                {claim.rejection_reason
                  ? `${t.vcRejectionReason}: ${claim.rejection_reason} · `
                  : ''}
                {t.subInvoiceRejectedNote}
              </p>
            )}
          </div>
        )}
        {view && !claimBlocksForm && (
          <PaymentMethodClaimForm
            methods={view.methods}
            amountPiasters={view.amount_piasters}
            busy={submitM.isPending}
            onSubmit={(method, reference, screenshot) =>
              void submit(method, reference, screenshot)
            }
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
