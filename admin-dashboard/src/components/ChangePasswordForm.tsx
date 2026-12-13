/**
 * ChangePasswordForm — self-service password change.
 * Backend contract: POST /auth/change-password
 * { current_password, new_password } (authenticated; CSRF via api()
 * inside the useChangePassword mutation).
 *
 * React Hook Form + Zod (internals wave): validation in place
 * (Field error under the input, Arabic): current required, new
 * >= 8 chars, new != current, repeat matches. A wrong current
 * password surfaces the server's message under that field too —
 * never a fake success. Mounted by pages/Profile.tsx.
 */
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { ApiError } from '../lib/api'
import { apiErrorLabel, useLang } from '../lib/i18n'
import { useChangePassword } from '../lib/queries-student'
import { Button, Card, Field, Input } from './ui'

interface FormValues {
  current: string
  next: string
  repeat: string
}

export function ChangePasswordForm() {
  const { t } = useLang()
  const changePassword = useChangePassword()

  const schema = useMemo(
    () =>
      z
        .object({
          current: z.string().min(1, t.fieldRequired),
          next: z.string().min(10, t.passwordTooShort),
          repeat: z.string(),
        })
        .refine((v) => v.next.length < 10 || v.next !== v.current, {
          message: t.passwordSameAsCurrent,
          path: ['next'],
        })
        .refine((v) => v.repeat === v.next, {
          message: t.passwordMismatch,
          path: ['repeat'],
        }),
    [t],
  )

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current: '', next: '', repeat: '' },
  })

  const busy = changePassword.isPending

  const submit = handleSubmit((values) => {
    changePassword.mutate(
      { current_password: values.current, new_password: values.next },
      {
        onSuccess: () => {
          reset()
          toast.success(t.changePasswordDone)
        },
        onError: (err) => {
          const message =
            err instanceof ApiError
              ? apiErrorLabel(t, err.message)
              : t.unknownError
          // A refused current password belongs under that field.
          if (
            err instanceof ApiError &&
            (err.status === 400 || err.status === 401 || err.status === 403)
          ) {
            setError('current', { message })
          } else {
            toast.error(message)
          }
        },
      },
    )
  })

  return (
    <Card className="p-5">
      <h2 className="font-bold text-text">{t.changePasswordTitle}</h2>
      <p className="mt-1 text-sm text-muted">{t.profilePasswordNote}</p>
      <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
        <Field label={t.currentPassword} required error={errors.current?.message}>
          <Input
            type="password"
            autoComplete="current-password"
            dir="ltr"
            className="ltr text-left"
            {...register('current')}
          />
        </Field>
        <Field label={t.newPassword} required error={errors.next?.message}>
          <Input
            type="password"
            autoComplete="new-password"
            dir="ltr"
            className="ltr text-left"
            {...register('next')}
          />
        </Field>
        <Field label={t.confirmNewPassword} required error={errors.repeat?.message}>
          <Input
            type="password"
            autoComplete="new-password"
            dir="ltr"
            className="ltr text-left"
            {...register('repeat')}
          />
        </Field>
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">
          {busy ? t.saving : t.changePasswordSubmit}
        </Button>
      </form>
    </Card>
  )
}
