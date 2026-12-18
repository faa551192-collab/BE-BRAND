import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
// @ts-expect-error node builtin available in vitest
import { readFileSync } from 'fs'
import { dateLong, dateTime, money, num, text, weekdayShort } from '../lib/format'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Field, FileInput, PasswordInput, StatusChip } from '../components/ui'
import { VirtualMobileRows } from '../components/resource'

const src = (p: string) => readFileSync(`src/${p}`, 'utf8') as string

describe('DeepSeek Tasks 00-10 acceptance', () => {
  it('01 motion features are async, not in entry imports', () => {
    expect(src('App.tsx')).toContain("import('./lib/motion-features')")
    expect(src('App.tsx')).not.toMatch(/import\{[^}]*domAnimation/)
    expect(src('lib/motion-features.ts')).toContain('domAnimation')
  })
  it('02 dock tokens + clearance + sticky save', () => {
    const css = src('index.css')
    expect(css).toContain('--dock-total')
    expect(css).toContain('100dvh')
    expect(src('index.css')).toContain('.dock-clearance')
  })
  it('03 white flash guard + themed skeleton', () => {
    const html = readFileSync('index.html', 'utf8') as string
    expect(html).toContain('be-brand-theme')
    expect(src('components/states.tsx')).toContain('page-skeleton')
  })
  it('04 TanStack Query abort + optimistic rollback wiring', () => {
    expect(src('lib/queryClient.ts')).toContain('staleTime: 30_000')
    expect(src('lib/hooks.ts')).toContain('signal')
    expect(src('components/resource.tsx')).toContain('setData(snapshot)')
  })
  it('05 widget boundary keeps shell alive with retry + id', () => {
    const Boom = () => { throw new Error('boom') }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<div>shell<ErrorBoundary widget label="w"><Boom/></ErrorBoundary></div>)
    expect(screen.getByText(/shell/)).toBeInTheDocument()
    expect(screen.getByText('إعادة المحاولة')).toBeInTheDocument()
    expect(screen.getByText(/رقم الخطأ/)).toBeInTheDocument()
  })
  it('06 placeholders never leak', () => {
    expect(money(null)).toContain('0'); expect(num(null)).toContain('0')
    expect(text(null)).toBe(''); expect(text('SOME_CODE')).toBe('')
    const { container } = render(<StatusChip value="unknown_code"/>)
    expect(container.textContent).toBe('')
  })
  it('06b one numeral system: Western digits in date/time, no raw ar-EG', () => {
    const eastern = /[\u0660-\u0669\u06f0-\u06f9]/
    expect(dateTime('2026-12-16T00:00:00')).toContain('16/12/2026')
    expect(dateTime('2026-12-16T00:00:00')).not.toMatch(eastern)
    expect(dateLong(new Date('2026-12-16T12:00:00'))).toContain('16')
    expect(dateLong(new Date('2026-12-16T12:00:00'))).not.toMatch(eastern)
    expect(weekdayShort(new Date('2026-12-16T12:00:00'))).not.toMatch(eastern)
    expect(dateTime('not-a-date')).toBe('')
    for (const p of ['lib/endpoints.ts', 'pages/calendar.tsx', 'components/ui.tsx'])
      expect(src(p)).not.toMatch(/toLocale(String|DateString|TimeString)\('ar-EG'\)/)
  })
  it('07 password toggle inside field, styled file input', () => {
    render(<><Field label="كلمة المرور"><PasswordInput/></Field>
      <FileInput onFile={() => {}}/></>)
    const toggle = screen.getByLabelText('إظهار كلمة المرور')
    expect(toggle.className).toContain('password-toggle')
    fireEvent.click(toggle)
    expect(screen.getByLabelText('إخفاء كلمة المرور')).toBeInTheDocument()
    expect(screen.queryByText(/Choose File|No file chosen/)).not.toBeInTheDocument()
  })
  it('08 org dedupe by id + role tiles differ', () => {
    expect(src('components/shell.tsx')).toContain('new Map(user.memberships.map')
    expect(src('pages/home.tsx')).toContain('STUDENT_TILES')
    expect(src('pages/home.tsx')).toContain('PARENT_TILES')
  })
  it('09 virtualized 500 rows renders a window only', () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: String(i), full_name: `طالب ${i}` }))
    const { container } = render(<VirtualMobileRows rows={rows}
      renderRow={r => <div>{String(r.full_name)}</div>}/>)
    expect(container.querySelector('[data-virtualized="true"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-index]').length).toBeLessThan(60)
  })
  it('10 PWA never caches API', () => {
    expect(src('sw.ts')).toContain('precacheAndRoute')
    expect(src('sw.ts')).toContain("startsWith('/api/')")
    expect(src('sw.ts')).not.toContain('runtimeCaching')
    const vite = readFileSync('vite.config.ts', 'utf8') as string
    // Fix Round 3.1: motion/features chunks must stay precached —
    // excluding them blanked the app offline. Only the QR (esm) and
    // English-string chunks stay excluded.
    expect(vite).toContain("'**/esm-*.js'")
    expect(vite).not.toContain("'**/motion-*.js'")
    expect(vite).not.toContain("'**/features-animation-*.js'")
  })
  it('11 fix2.1 finance owner-only, PWA shell, no debug route', () => {
    const auth = src('lib/auth.tsx')
    expect(auth).toContain("canFinance: role === 'ORGANIZATION_OWNER',")
    expect(auth).toContain('canRecordCollection:')
    expect(src('App.tsx')).toContain("path=\"/finance\" element={<Guard roles={['ORGANIZATION_OWNER']}>")
    expect(src('lib/nav.ts')).toContain("roles:['ORGANIZATION_OWNER']")
    const vite = readFileSync('vite.config.ts', 'utf8') as string
    expect(vite).not.toContain("'**/*.html'")
    expect(vite).toContain("name: 'BE BRAND — إدارة المركز'")
    expect(src('sw.ts')).toContain("createHandlerBoundToURL('/index.html')")
    expect(src('App.tsx')).not.toMatch(new RegExp('path="/(motion|showcase|debug)'))
    expect(src('pages/home.tsx')).not.toContain('فلوس الشهر')
  })
})
