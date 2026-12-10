/**
 * ErrorBoundary (Phase H5) — the safety net for unexpected crashes.
 *
 * An "error boundary" is a React class component that catches JavaScript
 * errors thrown while rendering its children and shows a fallback screen
 * instead of a blank white page. Without one, a single bad render kills
 * the whole app and the user has to reload manually.
 *
 * The fallback offers "إعادة المحاولة" (try again — resets the boundary
 * so the page renders once more) and a link back to the home page. The
 * error is logged to the console; sending it to the monitoring service
 * (Sentry — already wired on the backend) is a Phase 16 job, because it
 * needs a frontend Sentry DSN from the owner.
 */
import { Component, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card } from './ui'
import { translateOutsideReact } from '../lib/i18n'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Shown above the fallback text — defaults to a generic title. */
  title?: string
}

interface ErrorBoundaryState {
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack: string }): void {
    // Keep the real error visible to developers; users see the friendly card.
    console.error('ErrorBoundary caught:', error, info.componentStack)
  }

  private reset = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16">
        <Card className="p-6 text-center">
          <p className="text-4xl" aria-hidden="true">
            ⚠️
          </p>
          <h1 className="mt-3 text-lg font-bold text-text">
            {this.props.title ?? translateOutsideReact('unexpectedError')}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {translateOutsideReact('errorPageBody')}
          </p>
          <p className="mt-3 break-words rounded-lg bg-surface-muted px-3 py-2 text-start font-mono text-xs text-danger" dir="ltr">
            {error.message}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button onClick={this.reset}>{translateOutsideReact('retry')}</Button>
            <Link to="/">
              <Button variant="secondary">{translateOutsideReact('homePage')}</Button>
            </Link>
          </div>
        </Card>
      </div>
    )
  }
}
