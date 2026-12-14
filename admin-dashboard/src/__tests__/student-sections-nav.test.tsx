/**
 * Owner decision (Dec 13): student sections (نظرة عامة / دروسي /
 * امتحاناتي / رسومي) live in the side drawer + bottom nav like
 * every other page — no in-page tab bar (it overflowed at 360px
 * and cut نظرة عامة off). Each section is its own view via
 * /?section=…, read by StudentHome.
 */
// @ts-expect-error node builtin in test env
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Layout from '../components/Layout'
import { AuthProvider } from '../lib/auth'
import { LanguageProvider } from '../lib/i18n'
import { ThemeProvider } from '../lib/theme'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Me } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderShell(initialPath = '/') {
  const me: Me = {
    id: 'user-student',
    email: 'student@example.com',
    full_name: 'أحمد حسن',
    is_super_admin: false,
    memberships: [{ organization_id: ORG_ID, role: 'STUDENT' }],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/me')) return json(me)
      if (url.includes('/notifications/unread-count'))
        return json({ unread_count: 0 })
      if (url.includes('/announcements/active')) return json([])
      if (url.includes(`/organizations/${ORG_ID}`)) {
        return json({
          id: ORG_ID,
          name: 'مركز النور',
          slug: 'al-nour',
          phone: null,
          address: null,
          subscription_status: 'active',
          settings: {},
        })
      }
      return json({ error: { code: 'not_found', message: 'nf' } }, 404)
    }),
  )
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <Layout>
              <p>content</p>
            </Layout>
          </MemoryRouter>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
    </QueryClientProvider>,
  )
}

const SECTIONS: Array<[string, string]> = [
  ['نظرة عامة', '/'],
  ['دروسي', '/?section=learn'],
  ['امتحاناتي', '/?section=exams'],
  ['رسومي', '/?section=account'],
]

describe('student sections in drawer + bottom nav', () => {
  beforeEach(() => localStorage.clear())

  it('drawer lists the four sections plus calendar/reports/profile, no صفحتي', async () => {
    renderShell('/')
    const nav = await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })
    for (const [label, href] of SECTIONS) {
      expect(await within(nav).findByRole('link', { name: label })).toHaveAttribute(
        'href',
        href,
      )
    }
    expect(within(nav).getByRole('link', { name: 'التقويم' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'التقارير' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'حسابي' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'صفحتي' })).toBeNull()
  })

  it('bottom nav carries the same four sections + profile (five max)', async () => {
    renderShell('/?section=exams')
    const dock = await screen.findByRole('navigation', { name: /التنقل السريع|quick/i })
    const links = within(dock).getAllByRole('link')
    expect(links).toHaveLength(5)
    for (const [label, href] of SECTIONS) {
      expect(within(dock).getByRole('link', { name: label })).toHaveAttribute('href', href)
    }
    expect(within(dock).getByRole('link', { name: 'حسابي' })).toHaveAttribute(
      'href',
      '/profile',
    )
    // Active section follows the URL, in both navs.
    expect(within(dock).getByRole('link', { name: 'امتحاناتي' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByRole('link', { name: 'امتحاناتي' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).getByRole('link', { name: 'نظرة عامة' })).not.toHaveAttribute(
      'aria-current',
    )
  })

  it('StudentHome reads the section from the URL and has no tab bar', () => {
    const src = readFileSync('src/pages/StudentHome.tsx', 'utf8')
    expect(src).toContain('useSearchParams')
    expect(src).not.toContain('Organized tabs')
    expect(src).not.toContain('setTab')
  })
})
