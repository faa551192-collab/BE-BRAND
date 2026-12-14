import { Fragment, useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { MessageCircle, Plus, Receipt as ReceiptIcon } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import ReceiptDialog from '../components/ReceiptDialog'
import { StudentPicker } from '../components/StudentPicker'
import {
  VodafoneCashClaimsPanel,
  VodafoneCashSettingsCard,
} from '../components/VodafoneCash'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, feeStatusLabel, fmt, useLang } from '../lib/i18n'
import { egpToPiasters, formatDate, formatMoney, piastersToEgp } from '../lib/format'
import { useFeePayments, useFees } from '../lib/queries'
import {
  useArrearsTab,
  useCollectionHistoryTab,
  useCreateFee,
  useMonthlySummaryTab,
  useRecordPayment,
  useWaiveFee,
} from '../lib/queries-finance'
import { buildReminderMessage } from '../lib/phase20a'
import { whatsappUrl } from '../lib/whatsapp'
import { orgNameOrNeutral, useCurrentOrgIdentity } from '../lib/whiteLabel'
import type { Fee } from '../lib/types'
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
  Skeleton,
  SkeletonRows,
  Spinner,
  StatusBadge,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DataTable } from '../components/DataTable'

type Tab = 'fees' | 'arrears' | 'history' | 'summary' | 'vodafone'

export default function Finance() {
  const { org, isOwner } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  // Identity-leak fix (Dec 14): arrears WhatsApp reminders carry
  // the current org's name, never a hardcoded platform brand.
  const { identity } = useCurrentOrgIdentity(orgId)
  const orgName = orgNameOrNeutral(identity, t.orgFallbackName)
  const [tab, setTab] = useState<Tab>('fees')
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [pendingRefund, setPendingRefund] = useState<{ paymentId: string; amount: number; value: string } | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [histPage, setHistPage] = useState(1)
  const [arrearsPage, setArrearsPage] = useState(1)
  // Phase 20A: monthly summary (defaults to the current month).
  const now = new Date()
  const [summaryYear, setSummaryYear] = useState(now.getFullYear())
  const [summaryMonth, setSummaryMonth] = useState(now.getMonth() + 1)

  const [selected, setSelected] = useState<Fee | null>(null)
  const [payAmountEgp, setPayAmountEgp] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  // Phase 20A: quick pay from the list (no dialog), receipt, waive.
  const [quickPayFee, setQuickPayFee] = useState<Fee | null>(null)
  const [quickPayAmountEgp, setQuickPayAmountEgp] = useState('')
  const [quickPayMethod, setQuickPayMethod] = useState('cash')
  const [receiptFee, setReceiptFee] = useState<Fee | null>(null)
  const [waiveAmountEgp, setWaiveAmountEgp] = useState('')
  const [waiveReason, setWaiveReason] = useState('')

  // Per-section queries: each tab loads/fails on its own. The
  // monthly summary is OWNER-ONLY — supervision never requests it,
  // so amounts cannot leak through a hidden tab (privacy rule).
  const feesQ = useFees(orgId, {
    status: statusFilter || undefined,
    page,
    per_page: 20,
  })
  // Fee-form student selection is a server-side search picker
  // (StudentPicker, per_page 20) — no fetch-all of a 3,000-student
  // org on page mount.
  const arrearsQ = useArrearsTab(orgId, tab === 'arrears', arrearsPage)
  const historyQ = useCollectionHistoryTab(orgId, histPage, tab === 'history')
  const summaryQ = useMonthlySummaryTab(
    orgId,
    summaryYear,
    summaryMonth,
    tab === 'summary' && isOwner,
  )
  const paymentsQ = useFeePayments(orgId, selected?.id)
  const fees = feesQ.data ?? null
  const arrears = arrearsQ.data ?? null
  const history = historyQ.data ?? null
  const summary = summaryQ.data ?? null
  const payments = paymentsQ.data ?? null
  const errorOf = (q: { isError: boolean; error: unknown }) =>
    q.isError
      ? q.error instanceof Error
        ? apiErrorLabel(t, q.error.message)
        : t.unknownError
      : null

  const createFeeM = useCreateFee(orgId)
  const recordPaymentM = useRecordPayment(orgId)
  const waiveFeeM = useWaiveFee(orgId)
  const busy = createFeeM.isPending || recordPaymentM.isPending || waiveFeeM.isPending

  // Create-fee form: RHF + Zod (same pattern as Students), messages
  // from the existing i18n table; errors render in place via Field.
  const feeSchema = useMemo(
    () =>
      z.object({
        studentId: z.string().min(1, t.pickStudentAmount),
        amountEgp: z
          .string()
          .refine((v) => Number(v) > 0, t.pickStudentAmount),
        dueDate: z.string(),
        description: z.string(),
      }),
    [t],
  )
  type FeeFormValues = z.infer<typeof feeSchema>
  const feeForm = useForm<FeeFormValues>({
    resolver: zodResolver(feeSchema),
    defaultValues: { studentId: '', amountEgp: '', dueDate: '', description: '' },
  })

  const openFee = (fee: Fee) => {
    setSelected(fee)
    setPayAmountEgp('')
    setWaiveAmountEgp('')
    setWaiveReason('')
  }

  const failWith = (err: unknown) => {
    const message =
      err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
    setFormError(message)
  }

  const createFee = feeForm.handleSubmit(async (values) => {
    if (!orgId || busy) return
    setFormError(null)
    try {
      await createFeeM.mutateAsync({
        student_id: values.studentId,
        amount: egpToPiasters(Number(values.amountEgp)),
        due_date: values.dueDate || null,
        description: values.description || null,
      })
      feeForm.reset()
      setShowCreate(false)
      setSuccess(t.saveFee)
      toast.success(t.saveFee)
    } catch (err) {
      failWith(err)
    }
  })

  const recordPayment = async (
    e: FormEvent,
    reversalOf?: string,
    amountEgpOverride?: string,
  ) => {
    e.preventDefault()
    if (!orgId || !selected || busy) return
    setFormError(null)
    setSuccess(null)
    const amountPiasters = egpToPiasters(Number(amountEgpOverride ?? payAmountEgp))
    if (!(amountPiasters > 0)) {
      setFormError(reversalOf ? t.refundAmountPrompt : t.amountGreaterThanZero)
      return
    }
    try {
      await recordPaymentM.mutateAsync({
        feeId: selected.id,
        amount: reversalOf ? -amountPiasters : amountPiasters,
        method: payMethod,
        reversalOf,
      })
      setPayAmountEgp('')
      setSuccess(reversalOf ? t.refundRecorded : t.paymentRecorded)
      toast.success(reversalOf ? t.refundRecorded : t.paymentRecorded)
    } catch (err) {
      failWith(err)
    }
  }

  // Phase 20A: quick pay from the list — same endpoint as the
  // dialog's recordPayment, without opening the fee. Defaults to
  // the whole remaining balance.
  const quickPay = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !quickPayFee || busy) return
    setFormError(null)
    setSuccess(null)
    const amountPiasters = egpToPiasters(Number(quickPayAmountEgp))
    if (!(amountPiasters > 0)) {
      setFormError(t.amountGreaterThanZero)
      return
    }
    try {
      await recordPaymentM.mutateAsync({
        feeId: quickPayFee.id,
        amount: amountPiasters,
        method: quickPayMethod,
      })
      setQuickPayFee(null)
      setQuickPayAmountEgp('')
      setSuccess(t.paymentRecorded)
      toast.success(t.paymentRecorded)
    } catch (err) {
      failWith(err)
    }
  }

  // Phase 20A: waive a fee (discount / free month). Append-only: a
  // negative payment row (method='waiver') — the fee is never
  // edited or deleted. Empty amount = the whole balance.
  const waiveFee = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || busy) return
    setFormError(null)
    setSuccess(null)
    if (!waiveReason.trim()) {
      setFormError(t.waiveReasonRequired)
      return
    }
    if (waiveAmountEgp && (!Number.isFinite(Number(waiveAmountEgp)) || Number(waiveAmountEgp) <= 0)) {
      setFormError(t.invalidPrice)
      return
    }
    try {
      await waiveFeeM.mutateAsync({
        feeId: selected.id,
        amount: waiveAmountEgp ? egpToPiasters(Number(waiveAmountEgp)) : null,
        reason: waiveReason.trim(),
      })
      setWaiveAmountEgp('')
      setWaiveReason('')
      setSuccess(t.waiveDone)
      toast.success(t.waiveDone)
    } catch (err) {
      failWith(err)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.finance} subtitle={t.noOrgShort} />
  }

  const methodLabel = (method: string) =>
    method === 'vodafone_cash'
      ? t.vcName
      : method === 'instapay'
      ? t.instapayName
      : method === 'waiver'
      ? t.methodWaiver
      : method === 'cash'
        ? t.methodCash
        : method === 'transfer'
          ? t.methodTransfer
          : method === 'card'
            ? t.methodCard
            : method === 'wallet'
              ? t.methodWallet
              : t.paymentOther

  return (
    <div>
      <ConfirmDialog open={pendingRefund !== null} onOpenChange={(o) => !o && setPendingRefund(null)} title={pendingRefund ? fmt(t.refundPrompt, { amount: formatMoney(pendingRefund.amount, lang) }) : ''} destructive busy={busy} onConfirm={async () => { if (pendingRefund && pendingRefund.value !== '') await recordPayment(new Event('submit') as unknown as FormEvent, pendingRefund.paymentId, pendingRefund.value); setPendingRefund(null) }}>
        <Input type="number" inputMode="decimal" min="0" value={pendingRefund?.value ?? ''} onChange={(e) => setPendingRefund((p) => (p ? { ...p, value: e.target.value } : p))} aria-label={t.refundAction} />
      </ConfirmDialog>
      <PageHeader
        title={t.finance}
        subtitle={t.financeSubtitle}
        actions={
          <Button
            onClick={() => {
              // The create form lives on the fees tab only — from any
              // other tab, switch there and open it instead of
              // toggling a form the user cannot see.
              if (tab !== 'fees') {
                setTab('fees')
                setShowCreate(true)
              } else {
                setShowCreate((v) => !v)
              }
            }}
          >
            <Plus className="h-4 w-4" /> {t.addFee}
          </Button>
        }
      />

      {/* Visual layer: money-at-a-glance hero (loaded page only,
          labelled as shown). Amounts owner-only — supervision sees
          status counts, never money (Dec 12 privacy rule). */}
      {feesQ.isPending && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {fees && fees.items.length > 0 && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          {/* Honest scope: these sums/counts cover only the loaded
              page (20 rows, current status filter), never the whole
              org — say so above the numbers, for both roles. */}
          <p className="mb-3 text-sm font-semibold text-muted">
            {t.pageTotalOnly}
            {' — '}
            <bdi>
              {fees.items.length} / {fees.total}
            </bdi>
            {statusFilter && <> · {feeStatusLabel(t, statusFilter)}</>}
          </p>
          {isOwner ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.expectedMoney}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{formatMoney(fees.items.reduce((s, f) => s + (f.amount ?? 0), 0), lang)}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.collectedMoney}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-success px-3 py-0.5 text-on-success"><bdi>{formatMoney(fees.items.reduce((s, f) => s + (f.paid ?? 0), 0), lang)}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.remainingMoney}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-on-danger"><bdi>{formatMoney(fees.items.reduce((s, f) => s + (f.balance ?? 0), 0), lang)}</bdi></p>
            </div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-3 gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.statusPaid}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-success px-3 py-0.5 text-on-success"><bdi>{fees.items.filter((f) => f.status === 'paid').length}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.statusPartial}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{fees.items.filter((f) => f.status === 'partial').length}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.statusUnpaid}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-on-danger"><bdi>{fees.items.filter((f) => f.status === 'unpaid').length}</bdi></p>
            </div>
            </div>
          )}
        </Card>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant={tab === 'fees' ? 'primary' : 'secondary'} onClick={() => setTab('fees')}>
          {t.fees}
        </Button>
        <Button variant={tab === 'arrears' ? 'primary' : 'secondary'} onClick={() => setTab('arrears')}>
          {t.arrearsTab}
        </Button>
        <Button variant={tab === 'history' ? 'primary' : 'secondary'} onClick={() => setTab('history')}>
          {t.historyTab}
        </Button>
        {isOwner && (
          <Button variant={tab === 'summary' ? 'primary' : 'secondary'} onClick={() => setTab('summary')}>
            {t.monthlySummaryTab}
          </Button>
        )}
        <Button variant={tab === 'vodafone' ? 'primary' : 'secondary'} onClick={() => setTab('vodafone')}>
          {t.pmName}
        </Button>
      </div>

      {!isOwner && (
        <div className="mb-4 rounded-xl border border-border bg-surface-muted px-3 py-2 text-sm text-muted">
          {t.financeSupervisionNote}
        </div>
      )}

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

      {showCreate && tab === 'fees' && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addFeeTitle}</h2>
          <form onSubmit={createFee} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t.tableStudent} error={feeForm.formState.errors.studentId?.message}>
              <StudentPicker
                orgId={orgId}
                value={feeForm.watch('studentId')}
                onChange={(id) =>
                  feeForm.setValue('studentId', id, { shouldValidate: true })
                }
                placeholder={t.pickStudentPlaceholder}
                ariaLabel={t.pickStudentPlaceholder}
              />
            </Field>
            <Field label={t.amountEgp} error={feeForm.formState.errors.amountEgp?.message}>
              <Input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                {...feeForm.register('amountEgp')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.dueDate}>
              <Input
                type="date"
                {...feeForm.register('dueDate')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.descriptionLabel}>
              <Input {...feeForm.register('description')} />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={busy}>{t.saveFee}</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'fees' && (
        <>
          <Card className="mb-4 p-4">
            <Field label={t.filterByStatus}>
              <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }} className="w-full sm:w-48">
                <option value="">{t.allStatuses}</option>
                <option value="unpaid">{t.statusUnpaid}</option>
                <option value="partial">{t.statusPartial}</option>
                <option value="paid">{t.statusPaid}</option>
              </Select>
            </Field>
          </Card>
          {feesQ.isPending ? (
            <SkeletonRows rows={4} />
          ) : errorOf(feesQ) ? (
            <ErrorBox message={errorOf(feesQ) as string} onRetry={() => void feesQ.refetch()} />
          ) : fees && fees.items.length > 0 ? (
            <Card>
              <DataTable label={t.fees} className="rounded-t-[2rem]">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-3 py-3.5 text-start font-medium sm:px-4">{t.tableStudent}</th>
                      {isOwner && <th scope="col" className="px-3 py-3.5 text-start font-medium sm:px-4">{t.amountLabel}</th>}
                      {isOwner && <th scope="col" className="hidden px-4 py-3.5 text-start font-medium md:table-cell">{t.totalPaid}</th>}
                      {isOwner && <th scope="col" className="px-3 py-3.5 text-start font-medium sm:px-4">{t.remaining}</th>}
                      <th scope="col" className="px-3 py-3.5 text-start font-medium sm:px-4">{t.tableStatus}</th>
                      <th scope="col" className="hidden px-4 py-3.5 text-start font-medium md:table-cell">{t.dueLabel}</th>
                      <th scope="col" className="px-3 py-3.5 text-start font-medium sm:px-4">{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fees.items.map((f) => (
                      <Fragment key={f.id}>
                        <tr
                          className="cursor-pointer border-b border-border hover:bg-surface-muted"
                          onClick={() => openFee(f)}
                        >
                          <td className="px-3 py-3.5 font-medium text-text sm:px-4">
                            {/* Real button so keyboard/screen-reader
                                users can open the fee, not just row
                                clickers. */}
                            <button
                              type="button"
                              className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline"
                              onClick={(e) => {
                                e.stopPropagation()
                                openFee(f)
                              }}
                            >
                              {f.student_name ?? '—'}
                            </button>
                          </td>
                          {isOwner && <td className="px-3 py-3.5 text-muted sm:px-4"><bdi>{formatMoney(f.amount, lang)}</bdi></td>}
                          {isOwner && <td className="hidden px-4 py-3.5 text-muted md:table-cell"><bdi>{formatMoney(f.paid, lang)}</bdi></td>}
                          {isOwner && <td className="px-3 py-3.5 font-semibold text-text sm:px-4"><bdi>{formatMoney(f.balance, lang)}</bdi></td>}
                          <td className="px-3 py-3.5 sm:px-4">
                            <StatusBadge kind="feeStatus" value={f.status} />
                          </td>
                          <td className="hidden px-4 py-3.5 text-muted md:table-cell">
                            {f.due_date ? formatDate(f.due_date, lang) : '—'}
                          </td>
                          <td className="px-3 py-3.5 sm:px-4">
                            <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                              {f.status !== 'paid' && (
                                <Button
                                  variant="secondary"
                                  type="button"
                                  onClick={() => {
                                    setQuickPayFee(f)
                                    setQuickPayAmountEgp(
                                      f.balance != null ? String(piastersToEgp(f.balance)) : '',
                                    )
                                  }}
                                >
                                  {t.quickPay}
                                </Button>
                              )}
                              {isOwner && (
                              <Button
                                variant="ghost"
                                type="button"
                                onClick={() => setReceiptFee(f)}
                                aria-label={t.receiptBtn}
                              >
                                <ReceiptIcon className="h-4 w-4" />
                                <span className="hidden sm:inline">{t.receiptBtn}</span>
                              </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {/* Phase 20A: quick pay inline — record a
                            payment from the list, no dialog. */}
                        {quickPayFee?.id === f.id && (
                          <tr className="border-b border-border bg-surface-muted">
                            <td colSpan={7} className="px-4 py-3">
                              <form onSubmit={(e) => void quickPay(e)} className="flex flex-wrap items-end gap-3">
                                <Field label={t.payAmountPrefilled}>
                                  <Input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={quickPayAmountEgp}
                                    onChange={(e) => setQuickPayAmountEgp(e.target.value)}
                                    required
                                    dir="ltr"
                                    className="ltr w-44 text-left"
                                  />
                                </Field>
                                <Field label={t.paymentMethod}>
                                  <Select
                                    value={quickPayMethod}
                                    onChange={(e) => setQuickPayMethod(e.target.value)}
                                    className="w-32"
                                  >
                                    <option value="cash">{t.methodCash}</option>
                                    <option value="card">{t.methodCard}</option>
                                    <option value="transfer">{t.methodTransfer}</option>
                                    <option value="wallet">{t.methodWallet}</option>
                                  </Select>
                                </Field>
                                <Button type="submit" disabled={busy}>{t.payNow}</Button>
                                <Button
                                  variant="ghost"
                                  type="button"
                                  onClick={() => setQuickPayFee(null)}
                                >
                                  {t.cancel}
                                </Button>
                              </form>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                  {isOwner && (
                  <tfoot>
                    <tr className="border-t-2 border-border bg-surface-muted/60 font-bold text-text">
                      <td className="px-3 py-3.5 sm:px-4">{t.total}</td>
                      <td className="px-3 py-3.5 sm:px-4"><bdi>{formatMoney(fees.items.reduce((sum, f) => sum + (f.amount ?? 0), 0), lang)}</bdi></td>
                      <td className="hidden px-4 py-3.5 md:table-cell"><bdi>{formatMoney(fees.items.reduce((sum, f) => sum + (f.paid ?? 0), 0), lang)}</bdi></td>
                      <td className="px-3 py-3.5 sm:px-4"><bdi>{formatMoney(fees.items.reduce((sum, f) => sum + (f.balance ?? 0), 0), lang)}</bdi></td>
                      <td className="px-3 py-3.5 sm:px-4" />
                      <td className="hidden px-4 py-3.5 md:table-cell" />
                      <td className="px-3 py-3.5 sm:px-4" />
                    </tr>
                  </tfoot>
                  )}
              </DataTable>
              <Pagination page={page} perPage={20} total={fees.total} onPage={setPage} />
            </Card>
          ) : (
            <Card>
              <EmptyState
                message={statusFilter ? t.empty : t.noFeesYet}
                action={!statusFilter ? <Button onClick={() => setShowCreate(true)}>{t.addFee}</Button> : undefined}
              />
            </Card>
          )}
        </>
      )}

      {tab === 'arrears' && (
        <Card>
          {arrearsQ.isPending ? (
            <SkeletonRows rows={4} />
          ) : errorOf(arrearsQ) && !arrears ? (
            <ErrorBox message={errorOf(arrearsQ) as string} onRetry={() => void arrearsQ.refetch()} />
          ) : arrears && arrears.items.length > 0 ? (
            <>
              <div className="bg-warning-soft px-4 py-3 text-sm font-semibold text-warning">
                {isOwner
                  ? fmt(arrears.total === 1 ? t.totalArrearsOne : t.totalArrearsOther, { amount: formatMoney(arrears.total_outstanding, lang), count: arrears.total })
                  : fmt(t.arrearsStudentsCount, { count: arrears.total })}
              </div>
              <DataTable label={t.arrearsTab}>
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      {isOwner && <th scope="col" className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>}
                      {isOwner && <th scope="col" className="px-4 py-3 text-start font-medium">{t.totalPaid}</th>}
                      {isOwner && <th scope="col" className="px-4 py-3 text-start font-medium">{t.remaining}</th>}
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.daysOverdue}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {arrears.items.map((row) => {
                      // Backend arrears rows carry parent_phone
                      // (ArrearsRow) — no org-wide student list
                      // needed just to find a phone number.
                      const parentPhone = row.parent_phone ?? null
                      const wa = parentPhone
                        ? whatsappUrl(
                            parentPhone,
                            buildReminderMessage(
                              {
                                studentName: row.student_name ?? '',
                                amountText: row.balance != null ? formatMoney(row.balance, lang) : '',
                                dueText: row.due_date,
                                orgName,
                              },
                              t,
                            ),
                          )
                        : null
                      return (
                        <Fragment key={row.fee_id}>
                          <tr className="border-b border-border">
                            <td className="px-4 py-3 font-medium text-text">
                              {row.student_name ?? '—'}
                            </td>
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatMoney(row.amount, lang)}</bdi></td>}
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatMoney(row.paid, lang)}</bdi></td>}
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatMoney(row.balance, lang)}</bdi></td>}
                            <td className="px-4 py-3 text-muted">{row.days_overdue ?? '—'}</td>
                            <td className="px-4 py-3">
                              <div className="flex gap-1">
                                {wa ? (
                                  <a
                                    href={wa}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-12 items-center gap-1 rounded-full bg-whatsapp px-3 py-1.5 text-sm font-medium text-on-whatsapp hover:opacity-90"
                                    title={
                                      row.parent_whatsapp_opted_in
                                        ? undefined
                                        : t.whatsappOptInWarning
                                    }
                                  >
                                    <MessageCircle className="h-4 w-4" /> {t.whatsappReminderBtn}
                                  </a>
                                ) : (
                                  <span className="self-center text-xs text-faint">
                                    {t.noParentPhoneShort}
                                  </span>
                                )}
                                <Button
                                  variant="secondary"
                                  type="button"
                                  onClick={() => {
                                    setQuickPayFee({
                                      id: row.fee_id,
                                      organization_id: orgId,
                                      student_id: row.student_id,
                                      student_name: row.student_name,
                                      amount: row.amount,
                                      currency: 'EGP',
                                      due_date: row.due_date,
                                      description: null,
                                      status: row.status as Fee['status'],
                                      paid: row.paid,
                                      balance: row.balance,
                                      created_at: '',
                                      updated_at: '',
                                    })
                                    setQuickPayAmountEgp(row.balance != null ? String(piastersToEgp(row.balance)) : '')
                                  }}
                                >
                                  {t.quickPay}
                                </Button>
                              </div>
                            </td>
                          </tr>
                          {quickPayFee?.id === row.fee_id && tab === 'arrears' && (
                            <tr className="border-b border-border bg-surface-muted">
                              <td colSpan={6} className="px-4 py-3">
                                <form onSubmit={(e) => void quickPay(e)} className="flex flex-wrap items-end gap-3">
                                  <Field label={t.payAmountPrefilled}>
                                    <Input
                                      type="number"
                                      min="0.01"
                                      step="0.01"
                                      value={quickPayAmountEgp}
                                      onChange={(e) => setQuickPayAmountEgp(e.target.value)}
                                      required
                                      dir="ltr"
                                      className="ltr w-44 text-left"
                                    />
                                  </Field>
                                  <Field label={t.paymentMethod}>
                                    <Select
                                      value={quickPayMethod}
                                      onChange={(e) => setQuickPayMethod(e.target.value)}
                                      className="w-32"
                                    >
                                      <option value="cash">{t.methodCash}</option>
                                      <option value="card">{t.methodCard}</option>
                                      <option value="transfer">{t.methodTransfer}</option>
                                      <option value="wallet">{t.methodWallet}</option>
                                    </Select>
                                  </Field>
                                  <Button type="submit" disabled={busy}>{t.payNow}</Button>
                                  <Button
                                    variant="ghost"
                                    type="button"
                                    onClick={() => setQuickPayFee(null)}
                                  >
                                    {t.cancel}
                                  </Button>
                                </form>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
              </DataTable>
              {arrears.total > 20 && (
                <Pagination page={arrearsPage} perPage={20} total={arrears.total} onPage={setArrearsPage} />
              )}
            </>
          ) : (
            <EmptyState message={t.noArrears} />
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          {historyQ.isPending ? (
            <SkeletonRows rows={4} />
          ) : errorOf(historyQ) && !history ? (
            <ErrorBox message={errorOf(historyQ) as string} onRetry={() => void historyQ.refetch()} />
          ) : history && history.items.length > 0 ? (
            <>
              {isOwner && (
                <div className="bg-success-soft px-4 py-3 text-sm font-semibold text-success-soft-text">
                  {fmt(t.totalCollectedNet, { amount: formatMoney(history.total_collected, lang) })}
                </div>
              )}
              <DataTable label={t.historyTab}>
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      {isOwner && <th scope="col" className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>}
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.methodLabel}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.items.map((p) => (
                      <tr key={p.id} className="border-b border-border">
                        <td className="px-4 py-3 font-medium text-text">
                          {p.student_name ?? '—'}
                        </td>
                        {isOwner && (
                          <td className={`px-4 py-3 ${(p.amount ?? 0) < 0 ? 'text-danger' : 'text-muted'}`}>
                            <bdi>{formatMoney(p.amount, lang)}</bdi>
                            {p.reversal_of ? t.refundSuffix : ''}
                          </td>
                        )}
                        <td className="px-4 py-3 text-muted">{methodLabel(p.method)}</td>
                        <td className="px-4 py-3 text-muted">
                          <bdi>{formatDate(p.received_at, lang)}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
              <Pagination page={histPage} perPage={20} total={history.total} onPage={setHistPage} />
            </>
          ) : (
            <EmptyState message={t.noPayments} />
          )}
        </Card>
      )}

      {tab === 'summary' && isOwner && (
        <Card>
          <div className="p-4">
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Field label={t.monthLabel}>
                <Input
                  type="month"
                  value={`${summaryYear}-${String(summaryMonth).padStart(2, '0')}`}
                  onChange={(e) => {
                    const [y, m] = e.target.value.split('-').map(Number)
                    if (y && m) {
                      setSummaryYear(y)
                      setSummaryMonth(m)
                    }
                  }}
                  dir="ltr"
                  className="ltr w-44 text-left"
                />
              </Field>
              <Button variant="secondary" onClick={() => void summaryQ.refetch()}>
                {t.searchBtn}
              </Button>
            </div>
            {summary ? (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="bb-ticket min-w-0 p-4">
                    <p className="text-xs font-semibold">{t.incomeThisMonth}</p>
                    <div className="bb-ticket-divider my-2" aria-hidden="true" />
                    <p className="break-words text-base font-bold tabular-nums sm:text-lg"><bdi>{formatMoney(summary.income_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.expectedCol}</p>
                    <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg"><bdi>{formatMoney(summary.total_expected_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.collectedCol}</p>
                    <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg"><bdi>{formatMoney(summary.total_collected_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.remainingCol}</p>
                    <p className="break-words text-base font-bold tabular-nums text-text sm:text-lg"><bdi>{formatMoney(summary.total_remaining_piasters, lang)}</bdi>
                    </p>
                  </div>
                </div>
                <h3 className="mb-2 font-semibold text-text">{t.perGroupMoney}</h3>
                {summary.per_group.length > 0 ? (
                  <DataTable label={t.perGroupMoney}>
                      <thead>
                        <tr className="border-b border-border text-start text-muted">
                          <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                          <th scope="col" className="px-4 py-3 text-start font-medium">{t.collectedThisMonth}</th>
                          <th scope="col" className="px-4 py-3 text-start font-medium">{t.expectedCol}</th>
                          <th scope="col" className="px-4 py-3 text-start font-medium">{t.collectedCol}</th>
                          <th scope="col" className="px-4 py-3 text-start font-medium">{t.remainingCol}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.per_group.map((g) => (
                          <tr key={g.group_id} className="border-b border-border">
                            <td className="px-4 py-3 font-medium text-text">{g.group_name}</td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatMoney(g.collected_this_month_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatMoney(g.expected_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatMoney(g.collected_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatMoney(g.remaining_piasters, lang)}</bdi></td>
                          </tr>
                        ))}
                      </tbody>
                  </DataTable>
                ) : (
                  <EmptyState message={t.noGroupsStat} />
                )}
              </>
            ) : summaryQ.isPending ? (
              <SkeletonRows rows={3} />
            ) : errorOf(summaryQ) ? (
              <ErrorBox message={errorOf(summaryQ) as string} onRetry={() => void summaryQ.refetch()} />
            ) : (
              <EmptyState message={t.empty} />
            )}
          </div>
        </Card>
      )}

      {tab === 'vodafone' && orgId && (
        <div className="space-y-4">
          {isOwner && <VodafoneCashSettingsCard orgId={orgId} />}
          <VodafoneCashClaimsPanel orgId={orgId} isOwner={isOwner} />
        </div>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">
                {t.fee} {selected.student_name ?? ''} — <bdi>{formatMoney(selected.amount, lang)}</bdi>
              </DialogTitle>
              <DialogDescription>
                {t.totalPaid}: {formatMoney(selected.paid, lang)} · {t.remaining}: {formatMoney(selected.balance, lang)} ·{' '}
                {feeStatusLabel(t, selected.status)}
                {selected.waived ? ` · ${t.waivedLabel}: ${formatMoney(selected.waived, lang)}` : ''}
              </DialogDescription>
            </DialogHeader>
            {formError && (
              <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
                {formError}
              </div>
            )}

            {/* Phase 20A: printable / WhatsApp receipt. */}
            {isOwner && (
              <div className="mb-4">
                <Button variant="secondary" type="button" onClick={() => setReceiptFee(selected)}>
                  <ReceiptIcon className="h-4 w-4" /> {t.receiptBtn}
                </Button>
              </div>
            )}

            <h3 className="mb-2 font-semibold text-text">{t.paymentsTitle}</h3>
            {paymentsQ.isPending ? (
              <Spinner />
            ) : errorOf(paymentsQ) ? (
              <ErrorBox message={errorOf(paymentsQ) as string} onRetry={() => void paymentsQ.refetch()} />
            ) : payments && payments.items.length > 0 ? (
              <DataTable label={t.paymentsTitle} maxHeightClassName="" className="mb-6">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.amountLabel}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.methodLabel}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.tableDate}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.refundCol}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.items.map((p) => (
                      <tr key={p.id} className="border-b border-border">
                        <td className={`px-3 py-2 ${(p.amount ?? 0) < 0 ? 'text-danger' : 'text-text'}`}>
                          <bdi>{formatMoney(p.amount, lang)}</bdi>
                        </td>
                        <td className="px-3 py-2 text-muted">{methodLabel(p.method)}</td>
                        <td className="px-3 py-2 text-muted">
                          <bdi>{formatDate(p.received_at, lang)}</bdi>
                        </td>
                        <td className="px-3 py-2">
                          {p.reversal_of ? (
                            <span className="text-faint">{t.refundCol}</span>
                          ) : (
                            isOwner && p.amount != null && p.amount > 0 && (
                              <button
                                className="inline-flex min-h-12 items-center text-sm font-semibold text-danger underline-offset-4 hover:underline"
                                onClick={() =>
                                  setPendingRefund({ paymentId: p.id, amount: p.amount ?? 0, value: String(piastersToEgp(p.amount ?? 0)) })
                                }
                              >
                                {t.refundAction}
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
            ) : (
              <p className="mb-6 text-sm text-faint">{t.noPaymentsYet}</p>
            )}

            <form onSubmit={(e) => void recordPayment(e)}>
              <h3 className="mb-2 font-semibold text-text">{t.recordNewPayment}</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={t.amountEgp}>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={payAmountEgp}
                    onChange={(e) => setPayAmountEgp(e.target.value)}
                    required
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <Field label={t.paymentMethod}>
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="cash">{t.methodCash}</option>
                    <option value="card">{t.methodCard}</option>
                    <option value="transfer">{t.methodTransfer}</option>
                    <option value="wallet">{t.methodWallet}</option>
                  </Select>
                </Field>
                <div className="flex items-end">
                  <Button type="submit" disabled={busy}>{t.recordPaymentBtn}</Button>
                </div>
              </div>
              <p className="mt-2 text-xs text-faint">
                {t.idempotencyNote}
              </p>
            </form>

            {/* Phase 20A: waive a fee (discount / free month) —
                append-only: a negative payment row (method='waiver')
                with a reason. The fee itself is never edited or
                deleted. Empty amount = the whole balance. */}
            {isOwner && selected.balance != null && selected.balance > 0 && (
              <form onSubmit={(e) => void waiveFee(e)} className="mt-6 border-t border-border pt-4">
                <h3 className="mb-2 font-semibold text-text">{t.waiveTitle}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label={t.waiveAmountLabel}>
                    <Input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={waiveAmountEgp}
                      onChange={(e) => setWaiveAmountEgp(e.target.value)}
                      placeholder={String(piastersToEgp(selected.balance ?? 0))}
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                  <Field label={t.waiveReason}>
                    <Input
                      value={waiveReason}
                      onChange={(e) => setWaiveReason(e.target.value)}
                      placeholder={t.waiveReasonPlaceholder}
                    />
                  </Field>
                  <div className="flex items-end">
                    <Button type="submit" disabled={busy} variant="secondary">{t.waiveBtn}</Button>
                  </div>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}

      {receiptFee && (
        <ReceiptDialog orgId={orgId} feeId={receiptFee.id} onClose={() => setReceiptFee(null)} />
      )}
    </div>
  )
}
