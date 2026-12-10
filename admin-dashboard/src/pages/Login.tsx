import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { ApiError } from '../lib/api'
import { Button, Card, Field, Input } from '../components/ui'

/**
 * Login (redesigned): Be Brand cinema — near-black stage, red glow,
 * the teacher's photo as the anchor, huge BE BRAND wordmark. An
 * original design; the HULK reference's split-screen poster login was
 * the level bar, not the layout to copy.
 */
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
        setError(t.unexpectedError)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    // `dark` scope: this page lives outside Layout, so the token
    // classes (labels, borders, surfaces) resolve to their dark values.
    <div className="dark relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0a0a0c] px-4 py-10">
      <span
        className="cinema-word absolute top-6 start-0 whitespace-nowrap text-[96px] leading-none sm:text-[150px]"
        aria-hidden="true"
      >
        BE BRAND
      </span>
      <div className="cinema-glow pointer-events-none absolute -top-24 start-1/4 h-80 w-80 rounded-full" aria-hidden="true" />
      <div className="cinema-glow pointer-events-none absolute -bottom-32 end-0 h-80 w-80 rounded-full" aria-hidden="true" />

      <Card className="animate-fade-up relative w-full max-w-md border-white/10 bg-[#141416] p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <img
            src="/brand/teacher.jpg"
            alt={t.teacherName}
            className="mx-auto h-20 w-20 rounded-full object-cover ring-2 ring-[#e8112d] ring-offset-4 ring-offset-[#141416]"
          />
          <h1 className="mt-5 text-3xl font-black tracking-tight text-white">
            {t.appName}
            <span className="text-[#e8112d]" aria-hidden="true">.</span>
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">{t.loginSubtitle}</p>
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
              className="ltr border-white/10 bg-white/5 text-left text-white placeholder:text-zinc-500"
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
              className="ltr border-white/10 bg-white/5 text-left text-white placeholder:text-zinc-500"
            />
          </Field>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          <Button
            type="submit"
            className="w-full bg-[#e8112d] text-base font-extrabold text-white shadow-lg shadow-red-950/50 hover:bg-[#b30d24]"
            disabled={busy}
          >
            <LogIn className="h-4 w-4" />
            {busy ? t.loggingIn : t.loginButton}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-zinc-400">
          {t.teacherTagline}
        </p>
      </Card>
    </div>
  )
}
