/**
 * FRONTEND_PLAN Phase 1 (F1+F2) + live-evaluation fixes:
 * - neutral login is visible: dark scope, Be Brand red (no slate),
 *   bordered inputs, 44px+ forgot/language/eye targets;
 * - shared ui merges caller classes (cn) so dark cards / compact
 *   filter selects actually win over defaults;
 * - 48px primary controls, content-area PageSkeleton, bidi money.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Login from '../pages/Login'
import { AuthProvider } from '../lib/auth'
import { LanguageProvider } from '../lib/i18n'
import { Button, Card, EmptyState, MoneyText, PageSkeleton, Select } from '../components/ui'
import { prefetchRoute } from '../lib/routeChunks'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'no' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('neutral login (live-evaluation fix)', () => {
  it('renders a visible Be Brand login: dark scope, red identity, bordered fields', async () => {
    const { container } = render(
      <LanguageProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <Login />
          </MemoryRouter>
        </AuthProvider>
      </LanguageProvider>,
    )
    const heading = await screen.findByRole('heading', { name: /تسجيل الدخول/ })
    expect(heading.className).toContain('text-white')
    // Dark scope so token labels resolve light-on-dark.
    expect(container.querySelector('.dark')).not.toBeNull()
    // No off-brand slate anywhere on the neutral login.
    expect(container.innerHTML).not.toContain('#334155')
    expect(container.innerHTML).toContain('#e8112d')
    // Email + password inputs have a visible border/background.
    const email = container.querySelector('input[type="email"]')
    const password = container.querySelector('input[type="password"]')
    for (const input of [email, password]) {
      expect(input?.className).toContain('border-white/30')
      expect(input?.className).toContain('bg-white/10')
      expect(input?.className).toContain('min-h-12')
      // Default surface must not fight the dark field styling.
      expect(input?.className).not.toContain('bg-surface')
    }
    // Card is really dark (caller bg wins over bg-surface).
    const card = container.querySelector('.ui-card')
    expect(card?.className).toContain('bg-[#141416]')
    expect(card?.className).not.toContain('bg-surface')
    // Forgot + language are real tap targets.
    for (const name of [/نسيت كلمة المرور|Forgot/, /English|العربية/]) {
      const btn = screen.getByRole('button', { name })
      expect(btn.className).toContain('min-h-12')
    }
    // Submit is a 48px primary action.
    const submit = container.querySelector('button[type="submit"]')
    expect(submit?.className).toContain('min-h-12')
  })
})

describe('shared ui (F1/F2)', () => {
  it('Card/Select caller classes replace defaults (compact filters work)', () => {
    const { container } = render(
      <LanguageProvider>
        <Card className="bg-[#141416] p-4">x</Card>
        <Select className="w-40" aria-label="grade">
          <option value="">الكل</option>
        </Select>
        <Button>حفظ</Button>
      </LanguageProvider>,
    )
    const card = container.querySelector('.ui-card')
    expect(card?.className).toContain('bg-[#141416]')
    expect(card?.className).not.toContain('bg-surface')
    const select = screen.getByLabelText('grade')
    expect(select.className).toContain('w-40')
    expect(select.className).not.toContain('w-full')
    expect(select.className).toContain('min-h-12')
    expect(screen.getByRole('button', { name: 'حفظ' }).className).toContain('min-h-12')
  })

  it('PageSkeleton announces loading; EmptyState can carry an action; money is bidi-isolated', () => {
    const { container } = render(
      <LanguageProvider>
        <PageSkeleton />
        <EmptyState message="لا توجد بيانات" action={<Button>إضافة</Button>} />
        <MoneyText value="200 ج.م" />
      </LanguageProvider>,
    )
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.getByText('لا توجد بيانات')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'إضافة' })).toBeTruthy()
    const bdi = container.querySelector('bdi')
    expect(bdi?.textContent).toBe('200 ج.م')
  })

  it('prefetchRoute ignores unknown paths without throwing', () => {
    expect(() => prefetchRoute('/nope')).not.toThrow()
    expect(() => prefetchRoute('/')).not.toThrow()
  })
})
