import { useState } from 'react'
import { toast } from 'sonner'
import { Bell, CheckCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useMarkAllRead, useNotifications } from '../lib/queries'
import { useMarkNotificationRead } from '../lib/queries-student'
import type { NotificationItem } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  PageHeader,
  SkeletonRows,
} from '../components/ui'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'

/**
 * Notifications page (Phase 13): the caller's own notifications,
 * newest first, with an unread-only filter, pagination, mark-one-read
 * on click, and mark-all-read. Everything comes from the real API;
 * the backend only ever returns the caller's own rows.
 *
 * Phase H1: the list is a cached query (revisit within 30s renders
 * instantly, no spinner), and mark-all-read is optimistic — the chips
 * disappear the moment the button is tapped, rolling back only if the
 * server refuses.
 */
export default function Notifications() {
  const { org } = useAuth()
  const { t, lang } = useLang()
  const [page, setPage] = useState(1)
  const [unreadOnly, setUnreadOnly] = useState(false)

  const orgId = org?.organizationId
  const { data, isPending: loading, isError, error, refetch } = useNotifications(orgId, {
    unreadOnly,
    page,
  })
  const items: NotificationItem[] = data?.items ?? []
  const total = data?.total ?? 0
  const markAllRead = useMarkAllRead(orgId)

  const markOneRead = useMarkNotificationRead(orgId)
  const markRead = (id: string) => {
    if (!orgId) return
    markOneRead.mutate(id, {
      onError: (err) =>
        toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError),
    })
  }

  const markAll = () => {
    if (!orgId) return
    // Phase H4: transient Sonner confirmation for mark-all-read.
    markAllRead.mutate(undefined, {
      onSuccess: () => toast.success(t.markedAllRead),
    })
  }

  if (!orgId) {
    return <PageHeader title={t.notifications} subtitle={t.noOrganization} />
  }

  if (loading)
    return (
      <div>
        <PageHeader title={t.notifications} subtitle={t.unread} />
        <Card className="p-4">
          <SkeletonRows rows={5} />
        </Card>
      </div>
    )
  if (isError)
    return (
      <div>
        <PageHeader title={t.notifications} subtitle={t.unread} />
        <ErrorBox
          message={error instanceof Error ? apiErrorLabel(t, error.message) : t.unknownError}
          onRetry={() => void refetch()}
        />
      </div>
    )

  const totalPages = Math.max(1, Math.ceil(total / 20))

  return (
    <div>
      <PageHeader title={t.notifications} subtitle={unreadOnly ? `${total} · ${t.unread}` : `${total} · ${t.notifications}`} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* Phase H4: the All/Unread filter is a Radix Tabs control now —
            arrow-key movement between tabs and aria-selected come free. */}
        <Tabs
          value={unreadOnly ? 'unread' : 'all'}
          onValueChange={(v) => {
            setUnreadOnly(v === 'unread')
            setPage(1)
          }}
        >
          <TabsList>
            <TabsTrigger value="all" className="min-h-12">{t.viewAll}</TabsTrigger>
            <TabsTrigger value="unread" className="min-h-12">{t.unread}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button variant="secondary" disabled={markAllRead.isPending || total === 0} onClick={() => void markAll()} className="ms-auto min-w-0 flex-1 sm:flex-none">
          <CheckCheck className="h-4 w-4" /> {t.markAllRead}
        </Button>
      </div>

      {items.length === 0 ? (
        <Card className="p-5">
          <EmptyState message={t.noNotifications} />
        </Card>
      ) : (
        <ul className="space-y-2">
          {items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => markRead(n.id)}
                className={`block min-h-12 w-full rounded-2xl border p-4 text-start transition hover:bg-surface-muted ${
                  n.is_read
                    ? 'border-border bg-surface'
                    : 'border-accent/30 bg-accent-soft/60'
                }`}
              >
                <span className="flex items-start gap-3">
                  <Bell className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-bold text-text">{n.title}</span>
                    <span className="mt-0.5 block break-words text-sm text-muted [overflow-wrap:anywhere]">{n.body}</span>
                    <span className="mt-1 block text-xs text-faint">
                      <bdi>{formatDateTime(n.created_at, lang)}</bdi>
                    </span>
                  </span>
                  {!n.is_read && (
                    <span className="shrink-0 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-on-accent">
                      {t.unread}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-sm">
          <Button
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t.previous}
          </Button>
          <span className="text-muted">
            {t.page} {page} {t.of} {totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t.next}
          </Button>
        </div>
      )}
    </div>
  )
}
