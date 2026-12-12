/**
 * ChangePasswordForm — self-service password change.
 * Backend contract: POST /auth/change-password
 * { current_password, new_password } (authenticated; CSRF via api()).
 *
 * Validation is in place (Field error under the input, Arabic):
 * current required, new >= 8 chars, new != current, repeat matches.
 * A wrong current password surfaces the server's message in place
 * too — never a fake success. Mounted by pages/Profile.tsx.
 */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { Button, Card, Field, Input } from './ui'

export function ChangePasswordForm() {
  const { t } = useLang()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [errors, setErrors] = useState<{
    current?: string
    next?: string
    repeat?: string
  }>({})
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found: typeof errors = {}
    if (!current) found.current = t.fieldRequired
    if (next.length < 8) found.next = t.passwordTooShort
    else if (next === current) found.next = t.passwordSameAsCurrent
    if (repeat !== next) found.repeat = t.passwordMismatch
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { current_password: current, new_password: next },
      })
      setCurrent('')
      setNext('')
      setRepeat('')
      toast.success(t.changePasswordDone)
    } catch (err) {
      const message =
        err instanceof ApiError
          ? apiErrorLabel(t, err.message)
          : err instanceof Error
            ? err.message
            : t.unknownError
      // A refused current password belongs under that field.
      if (err instanceof ApiError && (err.status === 400 || err.status === 401 || err.status === 403)) {
        setErrors({ current: message })
      } else {
        toast.error(message)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-5">
      <h2 className="font-bold text-text">{t.changePasswordTitle}</h2>
      <p className="mt-1 text-sm text-muted">{t.profilePasswordNote}</p>
      <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
        <Field label={t.currentPassword} required error={errors.current}>
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            dir="ltr"
            className="ltr text-left"
          />
        </Field>
        <Field label={t.newPassword} required error={errors.next}>
          <Input
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            dir="ltr"
            className="ltr text-left"
          />
        </Field>
        <Field label={t.confirmNewPassword} required error={errors.repeat}>
          <Input
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            dir="ltr"
            className="ltr text-left"
          />
        </Field>
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">
          {busy ? t.saving : t.changePasswordSubmit}
        </Button>
      </form>
    </Card>
  )
}
