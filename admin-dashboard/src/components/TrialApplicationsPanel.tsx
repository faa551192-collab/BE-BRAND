/**
 * Super Admin review queue for teacher trial applications (owner
 * decision Dec 13, 22:47 EET): the owner judges each applicant's
 * identity, then approves (org + owner + free month open at once)
 * or rejects with a reason the applicant sees in status check.
 */
import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '../lib/api'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'
import { cn } from '../lib/utils'
import {
  useApproveTrialApplication,
  useRejectTrialApplication,
  useTrialApplications,
  type TrialApplicationRow,
} from '../lib/trialApplications'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  SkeletonRows,
  Textarea,
} from './ui'

const FILTERS = [
  { value: 'pending', key: 'trialFilterPending' },
  { value: 'approved', key: 'trialFilterApproved' },
  { value: 'rejected', key: 'trialFilterRejected' },
  { value: 'all', key: 'trialFilterAll' },
] as const

function ApplicationCard({ row }: { row: TrialApplicationRow }) {
  const { t } = useLang()
  const approve = useApproveTrialApplication()
  const reject = useRejectTrialApplication()
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')
  const busy = approve.isPending || reject.isPending

  const onApprove = async () => {
    try {
      await approve.mutateAsync(row.id)
      toast.success(t.trialApprovedToast)
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? apiErrorLabel(t, err.message)
          : t.unknownError,
      )
    }
  }

  const onReject = async () => {
    if (!reason.trim()) return
    try {
      await reject.mutateAsync({ id: row.id, reason: reason.trim() })
      toast.success(t.trialRejectedToast)
      setRejectOpen(false)
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? apiErrorLabel(t, err.message)
          : t.unknownError,
      )
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface-muted p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-black text-text">{row.full_name}</p>
          <p className="text-sm text-muted">
            {row.subject} · {row.area} · {row.student_count}{' '}
            {t.trialStudentsApprox}
          </p>
        </div>
        <Badge
          tone={
            row.status === 'pending'
              ? 'warning'
              : row.status === 'approved'
                ? 'success'
                : 'danger'
          }
        >
          {row.status === 'pending'
            ? t.trialFilterPending
            : row.status === 'approved'
              ? t.trialFilterApproved
              : t.trialFilterRejected}
        </Badge>
      </div>
      <div className="mt-2 space-y-1 text-sm text-text">
        <p dir="ltr" className="text-start">
          {row.phone} · {row.email}
        </p>
        <p>
          {t.trialGrades}: {row.grades.join('، ')}
          {row.org_name ? ` · ${row.org_name}` : ''}
        </p>
        <p className="rounded-xl bg-surface p-3">{row.identity_note}</p>
        <p className="text-xs text-muted">
          {t.trialAppliedAt} {formatDateTime(row.created_at)}
        </p>
        {row.status === 'rejected' && row.rejection_reason && (
          <p className="text-sm">
            <span className="font-bold">{t.trialRejectionReason}: </span>
            {row.rejection_reason}
          </p>
        )}
      </div>
      {row.status === 'pending' && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={onApprove}
              className="min-h-12"
            >
              {approve.isPending ? t.trialApproving : t.trialApprove}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => setRejectOpen((v) => !v)}
              className="min-h-12"
            >
              {t.trialReject}
            </Button>
          </div>
          {rejectOpen && (
            <div className="space-y-2">
              <Field label={t.trialRejectReasonLabel}>
                <Textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <Button
                type="button"
                variant="danger"
                disabled={busy || !reason.trim()}
                onClick={onReject}
                className="min-h-12"
              >
                {t.trialRejectConfirm}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function TrialApplicationsPanel({
  enabled,
}: {
  enabled: boolean
}) {
  const { t } = useLang()
  const [filter, setFilter] = useState<string>('pending')
  const query = useTrialApplications(
    filter === 'all' ? '' : filter,
    enabled,
  )
  const rows = query.data?.items ?? []
  const pendingCount = query.data?.pending_count ?? 0

  return (
    <Card className="mt-6 p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-text">{t.trialQueueTitle}</h2>
        {pendingCount > 0 && (
          <Badge tone="warning">
            {fmt('{count} {label}', {
              count: pendingCount,
              label: t.trialPendingCount,
            })}
          </Badge>
        )}
      </div>
      <p className="mb-4 text-sm text-muted">{t.trialQueueHint}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cn(
              'min-h-12 rounded-full border px-4 text-sm font-bold transition',
              filter === f.value
                ? 'border-accent bg-accent text-on-accent'
                : 'border-border bg-surface text-text',
            )}
          >
            {t[f.key]}
          </button>
        ))}
      </div>
      {query.isLoading ? (
        <SkeletonRows rows={3} />
      ) : query.isError ? (
        <ErrorBox
          message={t.unknownError}
          onRetry={() => void query.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState message={t.trialQueueEmpty} />
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <ApplicationCard key={row.id} row={row} />
          ))}
        </div>
      )}
    </Card>
  )
}
