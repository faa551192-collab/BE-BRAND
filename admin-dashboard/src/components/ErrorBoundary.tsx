import { Component, type ReactNode } from 'react'
type Kind = 'render'|'offline'|'chunk'
const kindOf = (e: Error): Kind => /chunk|dynamically imported|loading.*module/i.test(e.message) ? 'chunk'
  : typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'render'
export class ErrorBoundary extends Component<
  { children: ReactNode; label?: string; widget?: boolean },
  { err: Error|null; id: string }> {
  state = { err: null as Error|null, id: '' }
  static getDerivedStateFromError(err: Error) {
    return { err, id: Math.random().toString(36).slice(2, 8) }
  }
  componentDidCatch(err: Error) {
    const kind = kindOf(err)
    console.error('[ErrorBoundary]', this.props.label, kind, this.state.id, err)
    // Sentry-ready, PII/finance-free: route + kind + id only.
    const w = window as unknown as { Sentry?: { captureException: (e: unknown, o: unknown) => void } }
    w.Sentry?.captureException(err, { tags: { boundary: this.props.label ?? 'app', kind, error_id: this.state.id },
      extra: { route: location.pathname } })
    if (kind === 'chunk' && !sessionStorage.getItem('bb-chunk-reload')) {
      sessionStorage.setItem('bb-chunk-reload', '1'); location.reload()
    }
  }
  render() {
    if (!this.state.err) return this.props.children
    const kind = kindOf(this.state.err)
    // Wave 2A: class boundary may render outside LangProvider, so it
    // reads bb-lang directly; inline EN keeps it chunk-independent.
    const en = typeof localStorage !== 'undefined' && localStorage.getItem('bb-lang') === 'en'
    const msg = kind === 'offline'
      ? (en ? 'Check your internet connection and try again' : 'تحقق من الاتصال بالإنترنت وحاول مرة أخرى')
      : kind === 'chunk'
        ? (en ? 'A new app update arrived; refresh the page' : 'وصل تحديث جديد للتطبيق، حدّث الصفحة')
        : (en ? 'This screen stopped, but your data is safe. Try again.' : 'توقفت هذه الشاشة، لكن بياناتك سليمة. حاول مرة أخرى.')
    const body = <>
      <h1 className="text-xl font-black mb-2">{en ? 'Something unexpected happened' : 'حدث خطأ غير متوقع'}</h1>
      <p className="text-muted mb-2">{msg}</p>
      <p className="text-faint text-sm mb-4">{en ? 'Error number:' : 'رقم الخطأ:'} <bdi dir="ltr">{this.state.id}</bdi></p>
      <button className="btn btn-primary" onClick={() => this.setState({ err: null })}>{en ? 'Retry' : 'إعادة المحاولة'}</button>
      {!this.props.widget && <button className="btn btn-soft ms-2" onClick={() => location.href = '/'}>{en ? 'Home' : 'الرئيسية'}</button>}
    </>
    return this.props.widget
      ? <section role="alert" className="soft-card p-6 text-center">{body}</section>
      : <main role="alert" className="p-6 max-w-md mx-auto text-center">{body}</main>
  }
}
export const WidgetErrorBoundary = ({ children, label }: { children: ReactNode; label?: string }) =>
  <ErrorBoundary widget label={label}>{children}</ErrorBoundary>

/** Motion is decoration, never a boot dependency: if the LazyMotion
 * chunk fails to load (offline before first precache, stale deploy),
 * render the app without animation features instead of a blank
 * screen. m components degrade to plain elements. */
export class MotionBoundary extends Component<
  { children: ReactNode; fallback: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(err: Error) { console.warn('[MotionBoundary] animation features unavailable', err.message) }
  render() {
    return this.state.err
      ? <div className="bb-no-motion">{this.props.fallback}</div>
      : this.props.children
  }
}
