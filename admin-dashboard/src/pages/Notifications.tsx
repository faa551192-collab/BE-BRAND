import { useCallback, useEffect, useState } from 'react'
import { Bell, CheckCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type { NotificationItem, Page } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useLang } from '../lib/i18n'

/**
 * Notifications page (Phase 13): the caller's own notifications,
 * newest first, with an unread-only filter, pagination, mark-one-read
 * on click, and mark-all-read. Everything comes from the real API;
 * the backend only ever returns the caller's own rows.
 */
export default function Notifications() {
  const { org } = useAuth()
  const { t } = useLang()
  const [items, setItems] = useState<NotificationItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<NotificationItem>>(
        `/notifications${qs({ organization_id: orgId, unread_only: unreadOnly ? 1 : null, page, per_page: 20 })}`,
      )
      setItems(data.items)
      setTotal(data.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, unreadOnly, page])

  useEffect(() => {
    void load()
  }, [load])

  const markRead = async (id: string) => {
    if (!orgId) return
    try {
      await api(`/notifications/${id}/read${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
      })
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      )
    } catch {
      // Non-critical; the item just stays unread.
    }
  }

  const markAll = async () => {
    if (!orgId) return
    try {
      await api(`/notifications/read-all${qs({ organization_id: orgId })}`, {
        method: 'POST',
      })
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch {
      // Non-critical; the items just stay unread.
    }
  }

  if (!orgId) {
    return <PageHeader title={t.notifications} subtitle={t.noOrganization} />
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  const totalPages = Math.max(1, Math.ceil(total / 20))

  return (
    <div>
      <PageHeader title={t.notifications} subtitle={`${total} · ${t.unread}`} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          variant={unreadOnly ? 'primary' : 'secondary'}
          onClick={() => {
            setUnreadOnly(true)
            setPage(1)
          }}
        >
          {t.unread}
        </Button>
        <Button
          variant={!unreadOnly ? 'primary' : 'secondary'}
          onClick={() => {
            setUnreadOnly(false)
            setPage(1)
          }}
        >
          {t.viewAll}
        </Button>
        <Button variant="secondary" onClick={() => void markAll()} className="ms-auto">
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
                onClick={() => void markRead(n.id)}
                className={`block w-full rounded-2xl border p-4 text-start transition hover:bg-slate-50 ${
                  n.is_read
                    ? 'border-slate-200 bg-white opacity-70'
                    : 'border-indigo-200 bg-indigo-50/60'
                }`}
              >
                <span className="flex items-start gap-3">
                  <Bell className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-slate-900">{n.title}</span>
                    <span className="mt-0.5 block text-sm text-slate-600">{n.body}</span>
                    <span className="mt-1 block text-xs text-slate-400 ltr" dir="ltr">
                      {new Date(n.created_at).toLocaleString()}
                    </span>
                  </span>
                  {!n.is_read && (
                    <span className="shrink-0 rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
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
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <Button
            variant="secondary"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t.previous}
          </Button>
          <span className="text-slate-600">
            {t.page} {page} {t.of} {totalPages}
          </span>
          <Button
            variant="secondary"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t.next}
          </Button>
        </div>
      )}
    </div>
  )
}
