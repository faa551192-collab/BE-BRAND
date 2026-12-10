import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { useAuth } from '../lib/auth'
import { fmt, useLang } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { api, newIdempotencyKey, qs } from '../lib/api'
import {
  formatEgp,
  type Arrears,
  type CollectionHistory,
  type Fee,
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

type Tab = 'fees' | 'arrears' | 'history'

export default function Finance() {
  const { org } = useAuth()
  const { t, lang } = useLang()
  const [tab, setTab] = useState<Tab>('fees')
  const [fees, setFees] = useState<Page<Fee> | null>(null)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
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

  const [arrears, setArrears] = useState<Arrears | null>(null)
  const [history, setHistory] = useState<CollectionHistory | null>(null)
  const [histPage, setHistPage] = useState(1)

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
      setError(err instanceof Error ? err.message : t.unknownError)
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
    try {
      const data = await api<Arrears>(
        `/finance/arrears${qs({ organization_id: orgId, per_page: 20 })}`,
      )
      setArrears(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    }
  }, [orgId])

  const loadHistory = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<CollectionHistory>(
        `/finance/collection-history${qs({ organization_id: orgId, page: histPage, per_page: 20 })}`,
      )
      setHistory(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    }
  }, [orgId, histPage])

  useEffect(() => {
    void loadFees()
    void loadStudents()
  }, [loadFees, loadStudents])

  useEffect(() => {
    if (tab === 'arrears') void loadArrears()
    if (tab === 'history') void loadHistory()
  }, [tab, loadArrears, loadHistory])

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
    void loadPayments(fee)
  }

  const createFee = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    setFormError(null)
    const amountPiasters = Math.round(Number(feeAmountEgp) * 100)
    if (!feeStudentId || !(amountPiasters > 0)) {
      setFormError(t.pickStudentAmount)
      return
    }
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
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const recordPayment = async (
    e: FormEvent,
    reversalOf?: string,
    amountEgpOverride?: string,
  ) => {
    e.preventDefault()
    if (!orgId || !selected) return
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
      await loadPayments(selected)
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.finance} subtitle={t.noOrgShort} />
  }

  const statusLabel: Record<string, string> = {
    unpaid: t.statusUnpaid,
    partial: t.statusPartial,
    paid: t.statusPaid,
  }

  return (
    <div>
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

      <div className="mb-4 flex gap-2">
        <Button variant={tab === 'fees' ? 'primary' : 'secondary'} onClick={() => setTab('fees')}>
          {t.fees}
        </Button>
        <Button variant={tab === 'arrears' ? 'primary' : 'secondary'} onClick={() => setTab('arrears')}>
          {t.arrearsTab}
        </Button>
        <Button variant={tab === 'history' ? 'primary' : 'secondary'} onClick={() => setTab('history')}>
          {t.historyTab}
        </Button>
      </div>

      {formError && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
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
                    {s.full_name} · {s.grade_level}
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
              <Button type="submit">{t.saveFee}</Button>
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
              <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-48">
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
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.totalPaid}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.remaining}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableStatus}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.dueLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fees.items.map((f) => (
                      <tr
                        key={f.id}
                        className="cursor-pointer border-b border-border hover:bg-surface-muted"
                        onClick={() => openFee(f)}
                      >
                        <td className="px-4 py-3 font-medium text-text">{f.student_name ?? '—'}</td>
                        <td className="px-4 py-3 text-muted">{formatEgp(f.amount, lang)}</td>
                        <td className="px-4 py-3 text-muted">{formatEgp(f.paid, lang)}</td>
                        <td className="px-4 py-3 text-muted">{formatEgp(f.balance, lang)}</td>
                        <td className="px-4 py-3 text-muted">{statusLabel[f.status] ?? f.status}</td>
                        <td className="px-4 py-3 ltr text-left" dir="ltr">
                          {f.due_date ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} perPage={20} total={fees.total} onPage={setPage} />
            </Card>
          ) : (
            <Card>
              <EmptyState />
            </Card>
          )}
        </>
      )}

      {tab === 'arrears' && (
        <Card>
          {arrears && arrears.items.length > 0 ? (
            <>
              <div className="bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                {fmt(arrears.total === 1 ? t.totalArrearsOne : t.totalArrearsOther, { amount: formatEgp(arrears.total_outstanding, lang), count: arrears.total })}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.totalPaid}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.remaining}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.daysOverdue}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {arrears.items.map((row) => (
                      <tr key={row.fee_id} className="border-b border-border">
                        <td className="px-4 py-3 font-medium text-text">
                          {row.student_name ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-muted">{formatEgp(row.amount, lang)}</td>
                        <td className="px-4 py-3 text-muted">{formatEgp(row.paid, lang)}</td>
                        <td className="px-4 py-3 text-muted">{formatEgp(row.balance, lang)}</td>
                        <td className="px-4 py-3 text-muted">{row.days_overdue ?? '—'}</td>
                      </tr>
                    ))}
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
          {history && history.items.length > 0 ? (
            <>
              <div className="bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
                {fmt(t.totalCollectedNet, { amount: formatEgp(history.total_collected, lang) })}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.amountLabel}</th>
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
                        <td className={`px-4 py-3 ${p.amount < 0 ? 'text-danger' : 'text-muted'}`}>
                          {formatEgp(p.amount, lang)}
                          {p.reversal_of ? t.refundSuffix : ''}
                        </td>
                        <td className="px-4 py-3 text-muted">{p.method}</td>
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
            <EmptyState />
          )}
        </Card>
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
                {statusLabel[selected.status] ?? selected.status}
              </DialogDescription>
            </DialogHeader>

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
                        <td className={`px-3 py-2 ${p.amount < 0 ? 'text-danger' : 'text-text'}`}>
                          {formatEgp(p.amount, lang)}
                        </td>
                        <td className="px-3 py-2 text-muted">{p.method}</td>
                        <td className="px-3 py-2 ltr text-left" dir="ltr">
                          {formatDate(p.received_at, lang)}
                        </td>
                        <td className="px-3 py-2">
                          {p.reversal_of ? (
                            <span className="text-faint">{t.refundCol}</span>
                          ) : (
                            p.amount > 0 && (
                              <button
                                className="text-sm font-medium text-danger hover:underline"
                                onClick={() => {
                                  const next = window.prompt(
                                    fmt(t.refundPrompt, { amount: formatEgp(p.amount, lang) }),
                                    String(p.amount / 100),
                                  )
                                  if (next !== null && next !== '') {
                                    void recordPayment(
                                      new Event('submit') as unknown as FormEvent,
                                      p.id,
                                      next,
                                    )
                                  }
                                }}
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
                  <Button type="submit">{t.recordPaymentBtn}</Button>
                </div>
              </div>
              <p className="mt-2 text-xs text-faint">
                {t.idempotencyNote}
              </p>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
