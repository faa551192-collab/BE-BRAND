// Teacher WhatsApp settings (owner decision): each teacher connects
// THEIR OWN WhatsApp number, so absence/grade/fee messages reach
// parents from the teacher's number — never a shared platform one.
//
// Two ways in (backend: routers/whatsapp.py + whatsapp_config.py):
//  1. Embedded Signup — Meta's popup (FB JS SDK). Availability and
//     the public app_id/config_id come from the backend view's
//     `embedded_signup`; when unavailable the button is honestly
//     disabled with the reason shown, manual form still works.
//     The popup must yield code + waba_id + phone_number_id — the
//     backend requires all three.
//  2. Manual connect — phone_number_id + access token (both
//     required on EVERY connect; display_number + waba_id are
//     optional). The token field is write-only: never prefilled
//     (API only says has_access_token), cleared after a save.
// Either way the status lands 'pending'; only the verify button
// (POST test-status, checks with Meta) can make it 'connected',
// and a Meta refusal shows 'error' with the backend's last_error.
//
// Until a number is connected, the manual wa.me buttons elsewhere in
// the app keep working — the note at the bottom says so plainly.

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { MessageCircle, RefreshCw, Unlink } from 'lucide-react'
import { Badge, Button, Card, ErrorBox, Field, Input, Skeleton } from './ui'
import { ConfirmDialog } from './ConfirmDialog'
import { apiErrorLabel, useLang } from '../lib/i18n'
import {
  EmbeddedSignupCancelled,
  connectWhatsAppManual,
  disconnectWhatsApp,
  embeddedSignupConfig,
  getWhatsAppSettings,
  launchEmbeddedSignup,
  submitEmbeddedSignup,
  testWhatsAppStatus,
  type WhatsAppSettings,
} from '../lib/whatsappSettings'

export function WhatsAppSettingsCard({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [settings, setSettings] = useState<WhatsAppSettings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<
    'embedded' | 'manual' | 'disconnect' | 'refresh' | null
  >(null)
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false)
  const [showManual, setShowManual] = useState(false)

  // Manual form. The token starts (and returns to) empty always.
  const [displayNumber, setDisplayNumber] = useState('')
  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [wabaId, setWabaId] = useState('')
  const [accessToken, setAccessToken] = useState('')

  const applySettings = useCallback((next: WhatsAppSettings) => {
    setSettings(next)
    setDisplayNumber(next.display_number ?? '')
    setPhoneNumberId(next.phone_number_id ?? '')
    setWabaId(next.waba_id ?? '')
    setAccessToken('')
  }, [])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      applySettings(await getWhatsAppSettings(orgId))
    } catch (err) {
      setLoadError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, applySettings])

  useEffect(() => {
    void load()
  }, [load])

  const embeddedConfig = embeddedSignupConfig(settings?.embedded_signup)

  const connectEmbedded = async () => {
    if (!embeddedConfig) return
    setBusy('embedded')
    setError(null)
    try {
      const result = await launchEmbeddedSignup(embeddedConfig)
      if (!result.waba_id || !result.phone_number_id) {
        // Backend requires code + waba_id + phone_number_id; Meta's
        // popup did not hand back the ids, so nothing was connected.
        setError(t.waEmbeddedMissingIds)
        return
      }
      const next = await submitEmbeddedSignup(orgId, {
        code: result.code,
        waba_id: result.waba_id,
        phone_number_id: result.phone_number_id,
      })
      applySettings(next)
      // Backend stores it as 'pending' until test-status verifies.
      toast.success(t.waPendingToast)
    } catch (err) {
      if (err instanceof EmbeddedSignupCancelled) {
        setError(t.waEmbeddedCancelled)
      } else if (err instanceof Error && err.message !== 'facebook_sdk_unavailable') {
        setError(apiErrorLabel(t, err.message))
      } else {
        setError(t.waEmbeddedFailed)
      }
    } finally {
      setBusy(null)
    }
  }

  const saveManual = async (e: FormEvent) => {
    e.preventDefault()
    // Backend: phone_number_id + access_token required every time;
    // display_number + waba_id optional.
    if (!phoneNumberId.trim()) {
      setError(t.waManualRequired)
      return
    }
    if (!accessToken.trim()) {
      setError(t.waTokenRequired)
      return
    }
    setBusy('manual')
    setError(null)
    try {
      const next = await connectWhatsAppManual(orgId, {
        phone_number_id: phoneNumberId.trim(),
        access_token: accessToken.trim(),
        waba_id: wabaId.trim() || null,
        display_number: displayNumber.trim() || null,
      })
      applySettings(next) // also wipes the token out of the form
      toast.success(t.waManualSavedToast)
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    } finally {
      setBusy(null)
    }
  }

  const refreshStatus = async () => {
    setBusy('refresh')
    setError(null)
    try {
      // POST test-status: the backend verifies with Meta and returns
      // the full view (connected / error + last_error / templates).
      const next = await testWhatsAppStatus(orgId)
      applySettings(next)
      if (next.status === 'connected') toast.success(t.waConnectedToast)
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async () => {
    setBusy('disconnect')
    setError(null)
    try {
      applySettings(await disconnectWhatsApp(orgId))
      setConfirmingDisconnect(false)
      toast.success(t.waDisconnectedToast)
    } catch (err) {
      setError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    } finally {
      setBusy(null)
    }
  }

  if (loadError) {
    return (
      <Card className="mb-6 p-5">
        <h2 className="mb-3 font-bold text-text">{t.waSettingsTitle}</h2>
        <ErrorBox message={loadError} onRetry={() => void load()} />
      </Card>
    )
  }

  if (!settings) {
    return (
      <Card className="mb-6 p-5" aria-busy="true">
        <h2 className="mb-3 font-bold text-text">{t.waSettingsTitle}</h2>
        <Skeleton className="h-24 w-full" />
      </Card>
    )
  }

  const statusBadge =
    settings.status === 'connected'
      ? { tone: 'success' as const, label: t.waStatusConnected, hint: t.waStatusConnectedHint }
      : settings.status === 'pending'
        ? { tone: 'warning' as const, label: t.waStatusPending, hint: t.waStatusPendingHint }
        : settings.status === 'error'
          ? { tone: 'danger' as const, label: t.waStatusError, hint: t.waStatusErrorHint }
          : { tone: 'neutral' as const, label: t.waStatusDisconnected, hint: t.waStatusDisconnectedHint }

  const templateStatusLabel = (status: string) =>
    status === 'approved'
      ? t.waTemplateApproved
      : status === 'pending'
        ? t.waTemplatePending
        : status === 'rejected'
          ? t.waTemplateRejected
          : status === 'not_found'
            ? t.waTemplateNotFound
            : status === 'unknown'
              ? t.waTemplateUnknown
              : status

  return (
    <Card className="mb-6 p-5">
      <ConfirmDialog
        open={confirmingDisconnect}
        onOpenChange={setConfirmingDisconnect}
        title={t.waDisconnectConfirmTitle}
        description={t.waDisconnectConfirmBody}
        confirmLabel={t.waDisconnect}
        destructive
        busy={busy === 'disconnect'}
        onConfirm={disconnect}
      />

      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-whatsapp text-on-whatsapp">
          <MessageCircle className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-bold text-text">{t.waSettingsTitle}</h2>
        <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
      </div>

      <p className="mt-3 text-sm leading-6 text-muted">{t.waSettingsIntro}</p>
      <p className="mt-2 text-sm leading-6 text-muted">{statusBadge.hint}</p>

      {settings.display_number && settings.status !== 'disconnected' && (
        <p className="mt-3 text-sm text-muted">
          {t.waYourNumber}:{' '}
          <bdi dir="ltr" className="text-base font-extrabold text-text">
            {settings.display_number}
          </bdi>
        </p>
      )}

      {settings.status === 'error' && settings.last_error && (
        <div className="mt-3">
          <ErrorBox message={settings.last_error} />
        </div>
      )}

      {settings.token_expired && (
        <div className="mt-3">
          <ErrorBox message={t.waTokenExpired} />
        </div>
      )}

      {settings.status !== 'disconnected' && settings.templates.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-bold text-text">{t.waTemplatesTitle}</h3>
          <ul className="mt-2 space-y-1">
            {settings.templates.map((template) => (
              <li
                key={template.name}
                className="flex flex-wrap items-center gap-2 text-sm text-muted"
              >
                <bdi dir="ltr" className="font-semibold text-text">
                  {template.name}
                </bdi>
                <Badge
                  tone={
                    template.status === 'approved'
                      ? 'success'
                      : template.status === 'rejected' ||
                          template.status === 'not_found'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {templateStatusLabel(template.status)}
                </Badge>
                {template.status !== 'approved' && template.body && (
                  <span className="w-full rounded-xl bg-surface-muted p-3">
                    <span className="block text-xs leading-5">
                      {t.waTemplateCreateHint}
                    </span>
                    <span className="mt-1 block select-all font-semibold text-text">
                      {template.body}
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          className="min-h-12 bg-whatsapp text-on-whatsapp hover:opacity-90"
          disabled={!embeddedConfig || busy !== null}
          onClick={() => void connectEmbedded()}
        >
          <MessageCircle className="h-5 w-5" />
          {busy === 'embedded' ? t.waConnecting : t.waConnectOwn}
        </Button>
        {settings.status !== 'disconnected' && (
          <>
            <Button
              type="button"
              variant="secondary"
              className="min-h-12"
              disabled={busy !== null}
              onClick={() => void refreshStatus()}
            >
              <RefreshCw className="h-4 w-4" />
              {t.waRefreshStatus}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-12"
              disabled={busy !== null}
              onClick={() => setConfirmingDisconnect(true)}
            >
              <Unlink className="h-4 w-4" />
              {t.waDisconnect}
            </Button>
          </>
        )}
      </div>
      {!embeddedConfig && (
        <p className="mt-2 text-sm leading-6 text-muted">
          {t.waEmbeddedUnavailable}
        </p>
      )}

      <div className="mt-5 border-t border-border pt-4">
        <button
          type="button"
          aria-expanded={showManual}
          onClick={() => setShowManual((v) => !v)}
          className="min-h-12 text-start font-bold text-text underline-offset-4 hover:underline"
        >
          {t.waManualTitle}
        </button>
        {showManual && (
          <form onSubmit={saveManual} noValidate className="mt-2 space-y-4">
            <p className="text-sm leading-6 text-muted">{t.waManualHint}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t.waDisplayNumber} hint={t.waDisplayNumberHint}>
                <Input
                  value={displayNumber}
                  onChange={(e) => setDisplayNumber(e.target.value)}
                  placeholder="+20 115 579 5190"
                  dir="ltr"
                  className="ltr text-left"
                  inputMode="tel"
                  autoComplete="tel"
                />
              </Field>
              <Field label={t.waPhoneNumberId} required>
                <Input
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                  dir="ltr"
                  className="ltr text-left"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </Field>
              <Field label={t.waWabaId}>
                <Input
                  value={wabaId}
                  onChange={(e) => setWabaId(e.target.value)}
                  dir="ltr"
                  className="ltr text-left"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </Field>
              <Field
                label={t.waAccessToken}
                required
                hint={
                  settings.has_access_token
                    ? t.waAccessTokenSavedHint
                    : t.waAccessTokenHint
                }
              >
                <Input
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={
                    settings.has_access_token
                      ? t.waAccessTokenSavedPlaceholder
                      : undefined
                  }
                  dir="ltr"
                  className="ltr text-left"
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <Button type="submit" className="min-h-12" disabled={busy !== null}>
              {busy === 'manual' ? t.waManualSaving : t.waManualSave}
            </Button>
          </form>
        )}
      </div>

      {settings.manual_fallback_available && (
        <p className="mt-4 rounded-2xl bg-surface-muted p-3 text-sm leading-6 text-muted">
          {t.waFallbackNote}
        </p>
      )}
    </Card>
  )
}
