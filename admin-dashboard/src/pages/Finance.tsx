import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { MessageCircle, Plus, Receipt as ReceiptIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import ReceiptDialog from '../components/ReceiptDialog'
import {
  VodafoneCashClaimsPanel,
  VodafoneCashSettingsCard,
} from '../components/VodafoneCash'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, feeStatusLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { api, newIdempotencyKey, qs } from '../lib/api'
import { buildReminderMessage } from '../lib/phase20a'
import { whatsappUrl } from '../lib/whatsapp'
import {
  formatEgp,
  type Arrears,
  type CollectionHistory,
  type Fee,
  type MonthlySummary,
  type Page,
  type Payment,
  type Student,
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
import { ConfirmDialog } from '../components/ConfirmDialog'

type Tab = 'fees' | 'arrears' | 'history' | 'summary' | 'vodafone'

export default function Finance() {
  const { org, isOwner } = useAuth()
  const { t, lang } = useLang()
  const [tab, setTab] = useState<Tab>('fees')
  const [fees, setFees] = useState<Page<Fee> | null>(null)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingRefund, setPendingRefund] = useState<{ paymentId: string; amount: number; value: string } | null>(null)
  const [tabLoading, setTabLoading] = useState(false)
  const [showCreate, setShowCreate] = useState(false)

  const [students, setStudents] = useState<Student[]>([])
  const [feeStudentId, setFeeStudentId] = useState('')
  const [feeAmountEgp, setFeeAmountEgp] = useState('')
  const [feeDueDate, setFeeDueDate] = useState('')
  const [feeDescription, setFeeDescription] = useState('')

  const [selected, setSelected] = useState<Fee | null>(null)
  const [payments, setPayments] = useState<Page<Payment> | null>(null)
  const [payAmountEgp, setPayAmountEgp] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  // Phase 20A: quick pay from the list (no dialog), receipt, waive.
  const [quickPayFee, setQuickPayFee] = useState<Fee | null>(null)
  const [quickPayAmountEgp, setQuickPayAmountEgp] = useState('')
  const [quickPayMethod, setQuickPayMethod] = useState('cash')
  const [receiptFee, setReceiptFee] = useState<Fee | null>(null)
  const [waiveAmountEgp, setWaiveAmountEgp] = useState('')
  const [waiveReason, setWaiveReason] = useState('')

  const [arrears, setArrears] = useState<Arrears | null>(null)
  const [history, setHistory] = useState<CollectionHistory | null>(null)
  const [histPage, setHistPage] = useState(1)
  // Phase 20A: monthly summary (defaults to the current month).
  const now = new Date()
  const [summaryYear, setSummaryYear] = useState(now.getFullYear())
  const [summaryMonth, setSummaryMonth] = useState(now.getMonth() + 1)
  const [summary, setSummary] = useState<MonthlySummary | null>(null)

  const orgId = org?.organizationId

  const loadFees = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Fee>>(
        `/fees${qs({ organization_id: orgId, status: statusFilter || undefined, page, per_page: 20 })}`,
      )
      setFees(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, statusFilter, page])

  const loadStudents = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<Student>>(
        `/students${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      setStudents(data.items)
    } catch {
      setStudents([])
    }
  }, [orgId])

  const loadArrears = useCallback(async () => {
    if (!orgId) return
    setTabLoading(true)
    try {
      const data = await api<Arrears>(
        `/finance/arrears${qs({ organization_id: orgId, per_page: 20 })}`,
      )
      setArrears(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setTabLoading(false)
    }
  }, [orgId])

  const loadHistory = useCallback(async () => {
    if (!orgId) return
    setTabLoading(true)
    try {
      const data = await api<CollectionHistory>(
        `/finance/collection-history${qs({ organization_id: orgId, page: histPage, per_page: 20 })}`,
      )
      setHistory(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setTabLoading(false)
    }
  }, [orgId, histPage])

  useEffect(() => {
    void loadFees()
    void loadStudents()
  }, [loadFees, loadStudents])

  const loadSummary = useCallback(async () => {
    if (!orgId) return
    setTabLoading(true)
    try {
      const data = await api<MonthlySummary>(
        `/finance/monthly-summary${qs({ organization_id: orgId, year: summaryYear, month: summaryMonth })}`,
      )
      setSummary(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setTabLoading(false)
    }
  }, [orgId, summaryYear, summaryMonth])

  useEffect(() => {
    if (tab === 'arrears') void loadArrears()
    if (tab === 'history') void loadHistory()
    if (tab === 'summary') void loadSummary()
  }, [tab, loadArrears, loadHistory, loadSummary])

  const loadPayments = useCallback(
    async (fee: Fee) => {
      if (!orgId) return
      try {
        const data = await api<Page<Payment>>(
          `/fees/${fee.id}/payments${qs({ organization_id: orgId, per_page: 50 })}`,
        )
        setPayments(data)
      } catch {
        setPayments(null)
      }
    },
    [orgId],
  )

  const openFee = (fee: Fee) => {
    setSelected(fee)
    setPayAmountEgp('')
    setWaiveAmountEgp('')
    setWaiveReason('')
    void loadPayments(fee)
  }

  const createFee = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    if (busy) return
    setFormError(null)
    const amountPiasters = Math.round(Number(feeAmountEgp) * 100)
    if (!feeStudentId || !(amountPiasters > 0)) {
      setFormError(t.pickStudentAmount)
      return
    }
    setBusy(true)
    try {
      await api<Fee>(`/fees${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          student_id: feeStudentId,
          amount: amountPiasters,
          due_date: feeDueDate || null,
          description: feeDescription || null,
        },
      })
      setFeeStudentId('')
      setFeeAmountEgp('')
      setFeeDueDate('')
      setFeeDescription('')
      setShowCreate(false)
      setSuccess(t.saveFee)
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const recordPayment = async (
    e: FormEvent,
    reversalOf?: string,
    amountEgpOverride?: string,
  ) => {
    e.preventDefault()
    if (!orgId || !selected) return
    if (busy) return
    setFormError(null)
    setSuccess(null)
    const amountPiasters = Math.round(Number(amountEgpOverride ?? payAmountEgp) * 100)
    if (reversalOf) {
      if (!(amountPiasters > 0)) {
        setFormError(t.refundAmountPrompt)
        return
      }
    } else if (!(amountPiasters > 0)) {
      setFormError(t.amountGreaterThanZero)
      return
    }
    setBusy(true)
    try {
      const body: Record<string, unknown> = {
        amount: reversalOf ? -amountPiasters : amountPiasters,
        method: payMethod,
      }
      if (reversalOf) body.reversal_of = reversalOf
      await api(`/fees/${selected.id}/payments${qs({ organization_id: orgId })}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body,
      })
      setPayAmountEgp('')
      setSuccess(reversalOf ? t.refundRecorded : t.paymentRecorded)
      toast.success(reversalOf ? t.refundRecorded : t.paymentRecorded)
      await loadPayments(selected)
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  // Phase 20A: quick pay from the list — same endpoint as the
  // dialog's recordPayment, without opening the fee. Defaults to
  // the whole remaining balance.
  const quickPay = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !quickPayFee) return
    if (busy) return
    setFormError(null)
    setSuccess(null)
    const amountPiasters = Math.round(Number(quickPayAmountEgp) * 100)
    if (!(amountPiasters > 0)) {
      setFormError(t.amountGreaterThanZero)
      return
    }
    setBusy(true)
    try {
      await api(`/fees/${quickPayFee.id}/payments${qs({ organization_id: orgId })}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: { amount: amountPiasters, method: quickPayMethod },
      })
      setQuickPayFee(null)
      setQuickPayAmountEgp('')
      setSuccess(t.paymentRecorded)
      toast.success(t.paymentRecorded)
      await loadFees()
      await loadArrears()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  // Phase 20A: waive a fee (discount / free month). Append-only: a
  // negative payment row (method='waiver') — the fee is never
  // edited or deleted. Empty amount = the whole balance.
  const waiveFee = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected) return
    if (busy) return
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
    setBusy(true)
    try {
      await api(`/fees/${selected.id}/waive${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          amount: waiveAmountEgp ? Math.round(Number(waiveAmountEgp) * 100) : null,
          reason: waiveReason.trim(),
        },
      })
      setWaiveAmountEgp('')
      setWaiveReason('')
      setSuccess(t.waiveDone)
      toast.success(t.waiveDone)
      await loadPayments(selected)
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.finance} subtitle={t.noOrgShort} />
  }

  // Color + label (never color alone): paid green, partial amber,
  // unpaid red-soft — the three states read at a glance.
  const statusBadge: Record<string, string> = {
    unpaid: 'bg-accent-soft text-accent-soft-text',
    partial: 'bg-warning-soft text-warning',
    paid: 'bg-success-soft text-success-soft-text',
  }

  const methodLabel = (method: string) =>
    method === 'vodafone_cash'
      ? t.vcName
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
              : method

  return (
    <div>
      <ConfirmDialog open={pendingRefund !== null} onOpenChange={(o) => !o && setPendingRefund(null)} title={pendingRefund ? fmt(t.refundPrompt, { amount: formatEgp(pendingRefund.amount, lang) }) : ''} destructive busy={busy} onConfirm={async () => { if (pendingRefund && pendingRefund.value !== '') await recordPayment(new Event('submit') as unknown as FormEvent, pendingRefund.paymentId, pendingRefund.value); setPendingRefund(null) }}>
        <Input type="number" inputMode="decimal" min="0" value={pendingRefund?.value ?? ''} onChange={(e) => setPendingRefund((p) => (p ? { ...p, value: e.target.value } : p))} aria-label={t.refundAction} />
      </ConfirmDialog>
      <PageHeader
        title={t.finance}
        subtitle={t.financeSubtitle}
        actions={
          <Button
            onClick={() => {
              setFeeStudentId('')
              setShowCreate((v) => !v)
            }}
          >
            <Plus className="h-4 w-4" /> {t.addFee}
          </Button>
        }
      />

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
          {t.vcName}
        </Button>
      </div>

      {!isOwner && (
        <div className="mb-4 rounded-xl border border-border bg-surface-muted px-3 py-2 text-sm text-muted">
          {t.financeSupervisionNote}
        </div>
      )}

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

      {showCreate && tab === 'fees' && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addFeeTitle}</h2>
          <form onSubmit={createFee} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t.tableStudent}>
              <Select value={feeStudentId} onChange={(e) => setFeeStudentId(e.target.value)} required>
                <option value="">{t.pickStudentPlaceholder}</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} · {gradeLabel(t, s.grade_level)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.amountEgp}>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={feeAmountEgp}
                onChange={(e) => setFeeAmountEgp(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.dueDate}>
              <Input
                type="date"
                value={feeDueDate}
                onChange={(e) => setFeeDueDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.descriptionLabel}>
              <Input value={feeDescription} onChange={(e) => setFeeDescription(e.target.value)} />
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
          {loading ? (
            <Spinner />
          ) : error ? (
            <ErrorBox message={error} onRetry={() => void loadFees()} />
          ) : fees && fees.items.length > 0 ? (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-3 py-3.5 text-start font-medium sm:px-4">{t.tableStudent}</th>
                      {isOwner && <th className="px-3 py-3.5 text-start font-medium sm:px-4">{t.amountLabel}</th>}
                      {isOwner && <th className="hidden px-4 py-3.5 text-start font-medium md:table-cell">{t.totalPaid}</th>}
                      {isOwner && <th className="px-3 py-3.5 text-start font-medium sm:px-4">{t.remaining}</th>}
                      <th className="px-3 py-3.5 text-start font-medium sm:px-4">{t.tableStatus}</th>
                      <th className="hidden px-4 py-3.5 text-start font-medium md:table-cell">{t.dueLabel}</th>
                      <th className="px-3 py-3.5 text-start font-medium sm:px-4">{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fees.items.map((f) => (
                      <Fragment key={f.id}>
                        <tr
                          className="cursor-pointer border-b border-border hover:bg-surface-muted"
                          onClick={() => openFee(f)}
                        >
                          <td className="px-3 py-3.5 font-medium text-text sm:px-4">{f.student_name ?? '—'}</td>
                          {isOwner && <td className="px-3 py-3.5 text-muted sm:px-4"><bdi>{formatEgp(f.amount, lang)}</bdi></td>}
                          {isOwner && <td className="hidden px-4 py-3.5 text-muted md:table-cell"><bdi>{formatEgp(f.paid, lang)}</bdi></td>}
                          {isOwner && <td className="px-3 py-3.5 font-semibold text-text sm:px-4"><bdi>{formatEgp(f.balance, lang)}</bdi></td>}
                          <td className="px-3 py-3.5 sm:px-4">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold leading-5 ${statusBadge[f.status] ?? 'bg-surface-muted text-muted'}`}>
                              {feeStatusLabel(t, f.status)}
                            </span>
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
                                      f.balance != null ? String(f.balance / 100) : '',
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
                      <td className="px-3 py-3.5 sm:px-4"><bdi>{formatEgp(fees.items.reduce((sum, f) => sum + (f.amount ?? 0), 0), lang)}</bdi></td>
                      <td className="hidden px-4 py-3.5 md:table-cell"><bdi>{formatEgp(fees.items.reduce((sum, f) => sum + (f.paid ?? 0), 0), lang)}</bdi></td>
                      <td className="px-3 py-3.5 sm:px-4"><bdi>{formatEgp(fees.items.reduce((sum, f) => sum + (f.balance ?? 0), 0), lang)}</bdi></td>
                      <td className="px-3 py-3.5 sm:px-4" />
                      <td className="hidden px-4 py-3.5 md:table-cell" />
                      <td className="px-3 py-3.5 sm:px-4" />
                    </tr>
                  </tfoot>
                  )}
                </table>
              </div>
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
          {tabLoading && !arrears ? (
            <Spinner />
          ) : error && !arrears ? (
            <ErrorBox message={error} onRetry={() => void loadArrears()} />
          ) : arrears && arrears.items.length > 0 ? (
            <>
              <div className="bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                {isOwner
                  ? fmt(arrears.total === 1 ? t.totalArrearsOne : t.totalArrearsOther, { amount: formatEgp(arrears.total_outstanding, lang), count: arrears.total })
                  : fmt(t.arrearsStudentsCount, { count: arrears.total })}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      {isOwner && <th className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>}
                      {isOwner && <th className="px-4 py-3 text-start font-medium">{t.totalPaid}</th>}
                      {isOwner && <th className="px-4 py-3 text-start font-medium">{t.remaining}</th>}
                      <th className="px-4 py-3 text-start font-medium">{t.daysOverdue}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {arrears.items.map((row) => {
                      const parentPhone =
                        row.parent_phone ??
                        students.find((st) => st.id === row.student_id)?.parent_phone ??
                        null
                      const wa = parentPhone
                        ? whatsappUrl(
                            parentPhone,
                            buildReminderMessage(
                              {
                                studentName: row.student_name ?? '',
                                amountText: row.balance != null ? formatEgp(row.balance, lang) : '',
                                dueText: row.due_date,
                                orgName: 'Be Brand',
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
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatEgp(row.amount, lang)}</bdi></td>}
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatEgp(row.paid, lang)}</bdi></td>}
                            {isOwner && <td className="px-4 py-3 text-muted"><bdi>{formatEgp(row.balance, lang)}</bdi></td>}
                            <td className="px-4 py-3 text-muted">{row.days_overdue ?? '—'}</td>
                            <td className="px-4 py-3">
                              <div className="flex gap-1">
                                {wa ? (
                                  <a
                                    href={wa}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-green-700"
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
                                    setQuickPayAmountEgp(row.balance != null ? String(row.balance / 100) : '')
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
                </table>
              </div>
            </>
          ) : (
            <EmptyState message={t.noArrears} />
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          {tabLoading && !history ? (
            <Spinner />
          ) : error && !history ? (
            <ErrorBox message={error} onRetry={() => void loadHistory()} />
          ) : history && history.items.length > 0 ? (
            <>
              {isOwner && (
                <div className="bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
                  {fmt(t.totalCollectedNet, { amount: formatEgp(history.total_collected, lang) })}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      {isOwner && <th className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>}
                      <th className="px-4 py-3 text-start font-medium">{t.methodLabel}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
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
                            {formatEgp(p.amount, lang)}
                            {p.reversal_of ? t.refundSuffix : ''}
                          </td>
                        )}
                        <td className="px-4 py-3 text-muted">{methodLabel(p.method)}</td>
                        <td className="px-4 py-3 ltr text-left" dir="ltr">
                          {formatDate(p.received_at, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
              <Button variant="secondary" onClick={() => void loadSummary()}>
                {t.searchBtn}
              </Button>
            </div>
            {summary ? (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-green-50 p-3">
                    <p className="text-xs text-green-800">{t.incomeThisMonth}</p>
                    <p className="text-lg font-bold text-green-900"><bdi>{formatEgp(summary.income_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.expectedCol}</p>
                    <p className="text-lg font-bold text-text"><bdi>{formatEgp(summary.total_expected_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.collectedCol}</p>
                    <p className="text-lg font-bold text-text"><bdi>{formatEgp(summary.total_collected_piasters, lang)}</bdi>
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <p className="text-xs text-muted">{t.remainingCol}</p>
                    <p className="text-lg font-bold text-text"><bdi>{formatEgp(summary.total_remaining_piasters, lang)}</bdi>
                    </p>
                  </div>
                </div>
                <h3 className="mb-2 font-semibold text-text">{t.perGroupMoney}</h3>
                {summary.per_group.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-start text-muted">
                          <th className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                          <th className="px-4 py-3 text-start font-medium">{t.collectedThisMonth}</th>
                          <th className="px-4 py-3 text-start font-medium">{t.expectedCol}</th>
                          <th className="px-4 py-3 text-start font-medium">{t.collectedCol}</th>
                          <th className="px-4 py-3 text-start font-medium">{t.remainingCol}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.per_group.map((g) => (
                          <tr key={g.group_id} className="border-b border-border">
                            <td className="px-4 py-3 font-medium text-text">{g.group_name}</td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatEgp(g.collected_this_month_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatEgp(g.expected_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatEgp(g.collected_piasters, lang)}</bdi></td>
                            <td className="px-4 py-3 text-muted"><bdi>{formatEgp(g.remaining_piasters, lang)}</bdi></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState message={t.noGroupsStat} />
                )}
              </>
            ) : tabLoading ? (
              <Spinner />
            ) : error ? (
              <ErrorBox message={error} onRetry={() => void loadSummary()} />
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
              <DialogTitle>
                {t.fee} {selected.student_name ?? ''} — {formatEgp(selected.amount, lang)}
              </DialogTitle>
              <DialogDescription>
                {t.totalPaid}: {formatEgp(selected.paid, lang)} · {t.remaining}: {formatEgp(selected.balance, lang)} ·{' '}
                {feeStatusLabel(t, selected.status)}
                {selected.waived ? ` · ${t.waivedLabel}: ${formatEgp(selected.waived, lang)}` : ''}
              </DialogDescription>
            </DialogHeader>

            {/* Phase 20A: printable / WhatsApp receipt. */}
            {isOwner && (
              <div className="mb-4">
                <Button variant="secondary" type="button" onClick={() => setReceiptFee(selected)}>
                  <ReceiptIcon className="h-4 w-4" /> {t.receiptBtn}
                </Button>
              </div>
            )}

            <h3 className="mb-2 font-semibold text-text">{t.paymentsTitle}</h3>
            {payments && payments.items.length > 0 ? (
              <div className="mb-6 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-3 py-2 text-start font-medium">{t.amountLabel}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.methodLabel}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.tableDate}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.refundCol}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.items.map((p) => (
                      <tr key={p.id} className="border-b border-border">
                        <td className={`px-3 py-2 ${(p.amount ?? 0) < 0 ? 'text-danger' : 'text-text'}`}>
                          {formatEgp(p.amount, lang)}
                        </td>
                        <td className="px-3 py-2 text-muted">{methodLabel(p.method)}</td>
                        <td className="px-3 py-2 ltr text-left" dir="ltr">
                          {formatDate(p.received_at, lang)}
                        </td>
                        <td className="px-3 py-2">
                          {p.reversal_of ? (
                            <span className="text-faint">{t.refundCol}</span>
                          ) : (
                            isOwner && p.amount != null && p.amount > 0 && (
                              <button
                                className="inline-flex min-h-12 items-center text-sm font-semibold text-danger underline-offset-4 hover:underline"
                                onClick={() =>
                                  setPendingRefund({ paymentId: p.id, amount: p.amount ?? 0, value: String((p.amount ?? 0) / 100) })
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
                </table>
              </div>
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
                      placeholder={String((selected.balance ?? 0) / 100)}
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
