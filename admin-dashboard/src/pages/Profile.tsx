import { useState } from 'react'
import { MessageCircle, User, Volume2, VolumeX } from 'lucide-react'
import { playSound, setSoundsEnabled, soundsEnabled } from '../lib/sounds'
import { useAuth } from '../lib/auth'
import { useOrganization } from '../lib/queries-student'
import { roleLabel, useLang } from '../lib/i18n'
import { whatsappUrl } from '../lib/whatsapp'
import { Card, PageHeader } from '../components/ui'
import { ChangePasswordForm } from '../components/ChangePasswordForm'
import { TwoFactorCard } from '../components/TwoFactorCard'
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
  const orgId = org?.organizationId
  // Non-critical: a failed org read still shows the user's own info.
  const { data: orgData, isPending: orgPending } = useOrganization(orgId)

  const wa = whatsappUrl(orgData?.phone, t.forgotPassword)
  const [sounds, setSounds] = useState(soundsEnabled())

  // Name + role already headline the card above; the rows carry
  // only what the header does not repeat.
  const rows: Array<{ label: string; value: string; ltr?: boolean }> = [
    { label: t.profileEmail, value: user?.email ?? '—', ltr: true },
    ...(orgId
      ? [{ label: t.profileOrganization, value: orgData?.name ?? (orgPending ? t.loading : '—') }]
      : []),
  ]

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t.profileTitle} />
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-lg font-black text-on-accent" aria-hidden="true">
            {user?.full_name?.trim().charAt(0) || <User className="h-6 w-6" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold text-text" title={user?.full_name ?? undefined}>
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
              <dt className="shrink-0 text-muted">{row.label}</dt>
              <dd
                className={`min-w-0 break-all text-end font-semibold text-text ${row.ltr ? 'ltr' : ''}`}
                dir={row.ltr ? 'ltr' : undefined}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>


      <Card className="mt-4 p-5">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold text-text">{t.uiSounds}</p>
            <p className="text-sm text-muted">{t.uiSoundsHint}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={sounds}
            aria-label={t.uiSounds}
            onClick={() => { const next = !sounds; setSounds(next); setSoundsEnabled(next); if (next) playSound('success', true) }}
            className={`flex h-12 min-w-28 shrink-0 items-center justify-center gap-2 rounded-full border border-border px-4 font-bold transition ${sounds ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted'}`}
          >
            {sounds ? <Volume2 className="h-6 w-6" /> : <VolumeX className="h-6 w-6" />}
            <span>{sounds ? t.uiSoundsOn : t.uiSoundsOff}</span>
          </button>
        </div>
      </Card>

      <div className="mt-4">
        <ChangePasswordForm />
      </div>

      {/* Launch blocker: 2FA enrollment (renders only for
          eligible owner/admin/super-admin accounts). */}
      <div className="mt-4">
        <TwoFactorCard />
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
            className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-whatsapp px-4 py-2 text-sm font-bold text-on-whatsapp hover:opacity-90"
          >
            <MessageCircle className="h-4 w-4" />
            {t.profileContactTeacher}
          </a>
        )}
      </Card>
    </div>
  )
}
