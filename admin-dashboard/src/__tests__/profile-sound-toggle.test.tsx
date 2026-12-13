import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Profile from '../pages/Profile'
import { AuthProvider } from '../lib/auth'
import { LanguageProvider } from '../lib/i18n'
import { ThemeProvider } from '../lib/theme'
import type { Me, Role } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'
function json(body: unknown) { return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
function renderProfile(role: Role | null, lang: 'ar' | 'en', superAdmin = false) {
  localStorage.setItem('be-brand-lang', lang)
  const me: Me = { id: 'u1', email: 'x@example.com', full_name: 'Test User', is_super_admin: superAdmin, memberships: role ? [{ organization_id: ORG_ID, role }] : [] }
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/auth/me')) return json(me)
    if (url.includes(`/organizations/${ORG_ID}`)) return json({ id: ORG_ID, name: 'Org', slug: 'org', phone: null, address: null, subscription_status: 'active', settings: {} })
    return json({})
  }))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><ThemeProvider><LanguageProvider><AuthProvider><Profile /></AuthProvider></LanguageProvider></ThemeProvider></QueryClientProvider>)
}

describe('sound toggle visible in Profile for all roles', () => {
  beforeEach(() => localStorage.clear())
  it.each(['ORGANIZATION_OWNER','ADMIN','TEACHER','ASSISTANT','STUDENT','PARENT'] as Role[])('%s sees Arabic sound switch with state text', async (role) => {
    renderProfile(role, 'ar')
    const sw = await screen.findByRole('switch', { name: 'أصوات الواجهة' })
    expect(sw).toBeVisible()
    expect(sw.textContent).toMatch(/مفعّلة|مكتومة/)
  })
  it('super admin sees English sound switch with state text', async () => {
    renderProfile(null, 'en', true)
    const sw = await screen.findByRole('switch', { name: 'Interface sounds' })
    expect(sw).toBeVisible()
    expect(sw.textContent).toMatch(/On|Muted/)
  })
})
