import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { ApiError } from '../lib/api'
import { Button, Card, Field, Input } from '../components/ui'

export default function Login() {
  const { t } = useLang()
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await login(email.trim(), password)
      navigate('/', { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
      } else {
        setError('حدث خطأ غير متوقع')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-md p-8">
        <div className="mb-6 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-2xl font-extrabold text-white">
            B
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">{t.appName}</h1>
          <p className="mt-1 text-sm text-slate-500">{t.loginSubtitle}</p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <Field label={t.email}>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              autoComplete="email"
              required
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <Field label={t.password}>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              dir="ltr"
              className="ltr text-left"
            />
          </Field>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={busy}>
            <LogIn className="h-4 w-4" />
            {busy ? t.loggingIn : t.loginButton}
          </Button>
        </form>
      </Card>
    </div>
  )
}
