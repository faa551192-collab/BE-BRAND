import { useEffect, useState } from 'react'
import { MessageCircle, User } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { roleLabel, useLang } from '../lib/i18n'
import { whatsappUrl } from '../lib/whatsapp'
import type { Organization } from '../lib/types'
import { Card, PageHeader } from '../components/ui'
import { ChangePasswordForm } from '../components/ChangePasswordForm'
import { NotificationPreferencesCard } from '../components/GapQuickWins'

/**
 * Profile (Step 5): basic account page for student/parent (route is
 * open to every role). Shows the signed-in user's own info.
 *
 * Password change is real (POST /auth/change-password via
 * ChangePasswordForm). Forgot-password still goes through the
 * teacher/org WhatsApp link (WhatsApp-OTP is roadmap step 7).
 */
export default function Profile() {
  const { user, org, role, isSuperAdmin } = useAuth()
  const { t } = useLang()
  const [orgData, setOrgData] = useState<Organization | null>(null)

  const orgId = org?.organizationId
  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    api<Organization>(`/organizations/${orgId}`)
      .then((data) => {
        if (!cancelled) setOrgData(data)
      })
      .catch(() => {
        // Non-critical: the page still shows the user's own info.
      })
    return () => {
      cancelled = true
    }
  }, [orgId])

  const wa = whatsappUrl(orgData?.phone, t.forgotPassword)

  const rows: Array<{ label: string; value: string; ltr?: boolean }> = [
    { label: t.profileName, value: user?.full_name ?? '—' },
    { label: t.profileEmail, value: user?.email ?? '—', ltr: true },
    { label: t.profileRole, value: roleLabel(t, role, isSuperAdmin) },
    ...(orgId
      ? [{ label: t.profileOrganization, value: orgData?.name ?? t.loading }]
      : []),
  ]

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t.profileTitle} />
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent-soft-text">
            <User className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold text-text">
              {user?.full_name ?? '—'}
            </p>
            <p className="text-sm text-muted">{roleLabel(t, role, isSuperAdmin)}</p>
          </div>
        </div>
        <dl className="divide-y divide-border">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
            >
              <dt className="text-muted">{row.label}</dt>
              <dd
                className={`font-semibold text-text ${row.ltr ? 'ltr' : ''}`}
                dir={row.ltr ? 'ltr' : undefined}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="mt-4">
        <ChangePasswordForm />
      </div>

      {orgId && (
        <div className="mt-4">
          <NotificationPreferencesCard orgId={orgId} />
        </div>
      )}

      <Card className="mt-4 p-5">
        <p className="text-sm text-muted">{t.forgotPasswordHint}</p>
        {wa && (
          <a
            href={wa}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#25d366] px-4 py-2 text-sm font-bold text-white hover:opacity-90"
          >
            <MessageCircle className="h-4 w-4" />
            {t.profileContactTeacher}
          </a>
        )}
      </Card>
    </div>
  )
}
