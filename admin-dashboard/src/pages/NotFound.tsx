import { Link } from 'react-router-dom'
import { Compass, House } from 'lucide-react'
import { useLang } from '../lib/i18n'

/**
 * 404 (Phase D, designer review P0): a wrong or stale link used to
 * silently bounce to home, so the user thought the app "sent them
 * back". Now it says what happened in the brand voice — warm hero,
 * one primary action back to the role home ('/' resolves per role;
 * signed-out visitors land on login from there).
 */
export default function NotFound() {
  const { t } = useLang()
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="bb-hero animate-fade-up relative w-full max-w-xl overflow-hidden p-6 text-center sm:p-10">
        <span
          aria-hidden="true"
          className="cinema-word absolute -bottom-6 start-0 max-w-full truncate whitespace-nowrap text-[110px] leading-none sm:text-[150px]"
        >
          404
        </span>
        <div className="relative">
          <span className="bb-glass mx-auto flex h-16 w-16 items-center justify-center rounded-full">
            <Compass className="h-8 w-8 text-accent" aria-hidden="true" />
          </span>
          <p dir="ltr" className="mt-5 text-6xl font-black leading-none text-text">
            404
          </p>
          <h1 className="mt-4 text-3xl font-black leading-[1.2] text-text">
            {t.notFoundTitle}
            <span className="text-accent" aria-hidden="true">.</span>
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
            {t.notFoundBody}
          </p>
          <Link to="/" className="mt-6 inline-block">
            <span className="bb-capsule bb-glow inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-7 py-3 text-base font-extrabold text-on-accent transition hover:bg-accent-strong">
              <House className="h-5 w-5" aria-hidden="true" />
              {t.notFoundBack}
            </span>
          </Link>
        </div>
      </div>
    </main>
  )
}
