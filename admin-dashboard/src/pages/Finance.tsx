import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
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
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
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
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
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
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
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
      setFormError('اختر الطالب وأدخل مبلغًا أكبر من صفر')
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
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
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
        setFormError('أدخل مبلغ المرتجع (موجب — يُسجَّل سالبًا)')
        return
      }
    } else if (!(amountPiasters > 0)) {
      setFormError('أدخل مبلغًا أكبر من صفر')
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
      setSuccess(reversalOf ? 'تم تسجيل المرتجع' : 'تم تسجيل الدفعة')
      await loadPayments(selected)
      await loadFees()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (!orgId) {
    return <PageHeader title="المالية" subtitle="لا توجد منظمة مرتبطة بحسابك بعد." />
  }

  const statusLabel: Record<string, string> = {
    unpaid: 'غير مدفوع',
    partial: 'جزئي',
    paid: 'مدفوع',
  }

  return (
    <div>
      <PageHeader
        title="المالية"
        subtitle="الرسوم والمدفوعات والمتأخرات وسجل التحصيل"
        actions={
          <Button
            onClick={() => {
              setFeeStudentId('')
              setShowCreate((v) => !v)
            }}
          >
            <Plus className="h-4 w-4" /> إضافة رسم
          </Button>
        }
      />

      <div className="mb-4 flex gap-2">
        <Button variant={tab === 'fees' ? 'primary' : 'secondary'} onClick={() => setTab('fees')}>
          الرسوم
        </Button>
        <Button variant={tab === 'arrears' ? 'primary' : 'secondary'} onClick={() => setTab('arrears')}>
          المتأخرات
        </Button>
        <Button variant={tab === 'history' ? 'primary' : 'secondary'} onClick={() => setTab('history')}>
          سجل التحصيل
        </Button>
      </div>

      {formError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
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
          <h2 className="mb-4 font-bold text-slate-900">إضافة رسم جديد</h2>
          <form onSubmit={createFee} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="الطالب">
              <Select value={feeStudentId} onChange={(e) => setFeeStudentId(e.target.value)} required>
                <option value="">اختر طالبًا…</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} · {s.grade_level}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="المبلغ (جنيه)">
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
            <Field label="تاريخ الاستحقاق">
              <Input
                type="date"
                value={feeDueDate}
                onChange={(e) => setFeeDueDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label="الوصف">
              <Input value={feeDescription} onChange={(e) => setFeeDescription(e.target.value)} />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit">حفظ الرسم</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                إلغاء
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'fees' && (
        <>
          <Card className="mb-4 p-4">
            <Field label="تصفية بالحالة">
              <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-48">
                <option value="">كل الحالات</option>
                <option value="unpaid">غير مدفوع</option>
                <option value="partial">جزئي</option>
                <option value="paid">مدفوع</option>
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
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">المبلغ</th>
                      <th className="px-4 py-3 text-start font-medium">المدفوع</th>
                      <th className="px-4 py-3 text-start font-medium">المتبقي</th>
                      <th className="px-4 py-3 text-start font-medium">الحالة</th>
                      <th className="px-4 py-3 text-start font-medium">الاستحقاق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fees.items.map((f) => (
                      <tr
                        key={f.id}
                        className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                        onClick={() => openFee(f)}
                      >
                        <td className="px-4 py-3 font-medium text-slate-800">{f.student_name ?? '—'}</td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(f.amount)}</td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(f.paid)}</td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(f.balance)}</td>
                        <td className="px-4 py-3 text-slate-600">{statusLabel[f.status] ?? f.status}</td>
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
                إجمالي المتأخرات: {formatEgp(arrears.total_outstanding)} · {arrears.total} رسم متأخر
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">المبلغ</th>
                      <th className="px-4 py-3 text-start font-medium">المدفوع</th>
                      <th className="px-4 py-3 text-start font-medium">المتبقي</th>
                      <th className="px-4 py-3 text-start font-medium">أيام التأخير</th>
                    </tr>
                  </thead>
                  <tbody>
                    {arrears.items.map((row) => (
                      <tr key={row.fee_id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {row.student_name ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(row.amount)}</td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(row.paid)}</td>
                        <td className="px-4 py-3 text-slate-600">{formatEgp(row.balance)}</td>
                        <td className="px-4 py-3 text-slate-600">{row.days_overdue ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState message="لا توجد متأخرات — كل الرسوم مسددة" />
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          {history && history.items.length > 0 ? (
            <>
              <div className="bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
                إجمالي المحصّل (صافي): {formatEgp(history.total_collected)}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-4 py-3 text-start font-medium">الطالب</th>
                      <th className="px-4 py-3 text-start font-medium">المبلغ</th>
                      <th className="px-4 py-3 text-start font-medium">الطريقة</th>
                      <th className="px-4 py-3 text-start font-medium">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.items.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {p.student_name ?? '—'}
                        </td>
                        <td className={`px-4 py-3 ${p.amount < 0 ? 'text-red-600' : 'text-slate-600'}`}>
                          {formatEgp(p.amount)}
                          {p.reversal_of ? ' (مرتجع)' : ''}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{p.method}</td>
                        <td className="px-4 py-3 ltr text-left" dir="ltr">
                          {new Date(p.received_at).toLocaleDateString('ar-EG')}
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
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
          <Card className="mt-10 w-full max-w-2xl p-6">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  رسم {selected.student_name ?? ''} — {formatEgp(selected.amount)}
                </h2>
                <p className="text-sm text-slate-500">
                  المدفوع: {formatEgp(selected.paid)} · المتبقي: {formatEgp(selected.balance)} ·{' '}
                  {statusLabel[selected.status] ?? selected.status}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <h3 className="mb-2 font-semibold text-slate-900">المدفوعات</h3>
            {payments && payments.items.length > 0 ? (
              <div className="mb-6 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-slate-500">
                      <th className="px-3 py-2 text-start font-medium">المبلغ</th>
                      <th className="px-3 py-2 text-start font-medium">الطريقة</th>
                      <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                      <th className="px-3 py-2 text-start font-medium">مرتجع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.items.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100">
                        <td className={`px-3 py-2 ${p.amount < 0 ? 'text-red-600' : 'text-slate-700'}`}>
                          {formatEgp(p.amount)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{p.method}</td>
                        <td className="px-3 py-2 ltr text-left" dir="ltr">
                          {new Date(p.received_at).toLocaleDateString('ar-EG')}
                        </td>
                        <td className="px-3 py-2">
                          {p.reversal_of ? (
                            <span className="text-slate-400">مرتجع</span>
                          ) : (
                            p.amount > 0 && (
                              <button
                                className="text-sm font-medium text-red-600 hover:underline"
                                onClick={() => {
                                  const next = window.prompt(
                                    `مبلغ المرتجع بالجنيه لدفعة ${formatEgp(p.amount)}:`,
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
                                إرجاع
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
              <p className="mb-6 text-sm text-slate-400">لا توجد مدفوعات بعد</p>
            )}

            <form onSubmit={(e) => void recordPayment(e)}>
              <h3 className="mb-2 font-semibold text-slate-900">تسجيل دفعة جديدة</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="المبلغ (جنيه)">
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
                <Field label="طريقة الدفع">
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="cash">نقدي</option>
                    <option value="card">بطاقة</option>
                    <option value="transfer">تحويل</option>
                    <option value="wallet">محفظة</option>
                  </Select>
                </Field>
                <div className="flex items-end">
                  <Button type="submit">تسجيل الدفعة</Button>
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                كل دفعة تُسجَّل بمفتاح Idempotency فريد — إعادة الإرسال لا تكرر الدفعة.
              </p>
            </form>
          </Card>
        </div>
      )}
    </div>
  )
}
