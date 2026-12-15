/**
 * Profile discoverability: حسابي (/profile — the only place to
 * change your own password) must be reachable for EVERY role, not
 * just student/parent. Staff used to reach it only by typing the
 * URL: the sidebar hid it, the command palette excluded it, and
 * the header name was plain text. The super-admin with no org
 * keeps platform + حسابي (nothing else).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Layout from '../components/Layout'
import { useCommandPaletteItems } from '../components/CommandPalette'
import { AuthProvider } from '../lib/auth'
import { LanguageProvider } from '../lib/i18n'
import { ThemeProvider } from '../lib/theme'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Me, Role } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(me: Me) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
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
  })
  vi.stubGlobal('fetch', fetchMock)
}

/** Probe: renders the palette destinations as text for assertion. */
function PaletteProbe() {
  const items = useCommandPaletteItems()
  return <p data-testid="palette-paths">{items.map((i) => i.path).join(' ')}</p>
}

function renderShell(me: Me) {
  installFetch(me)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <MemoryRouter>
            <Layout>
              <PaletteProbe />
            </Layout>
          </MemoryRouter>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
    </QueryClientProvider>,
  )
}

function me(role: Role | null, isSuperAdmin = false): Me {
  return {
    id: 'user-x',
    email: 'x@example.com',
    full_name: 'مصطفى رأفت',
    is_super_admin: isSuperAdmin,
    memberships: role ? [{ organization_id: ORG_ID, role }] : [],
  }
}

describe('profile (حسابي) discoverability for all roles', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it.each([
    ['ORGANIZATION_OWNER'],
    ['ADMIN'],
    ['TEACHER'],
    ['ASSISTANT'],
  ] as Array<[Role]>)('%s sees حسابي in the sidebar, footer, header and palette', async (role) => {
    renderShell(me(role))
    // Sidebar item.
    const nav = await screen.findByRole('navigation', {
      name: 'القائمة الرئيسية',
    })
    const sidebarLink = await within(nav).findByRole('link', {
      name: 'حسابي',
    })
    expect(sidebarLink).toHaveAttribute('href', '/profile')
    // Sidebar footer name/role block + header name are also links
    // to /profile (≥48px targets: min-h-12).
    const profileLinks = screen.getAllByRole('link', { name: 'حسابي' })
    expect(profileLinks.length).toBeGreaterThanOrEqual(3)
    for (const link of profileLinks) {
      expect(link).toHaveAttribute('href', '/profile')
    }
    const footer = profileLinks.find((l) =>
      l.textContent?.includes('مصطفى رأفت'),
    )
    expect(footer).toBeDefined()
    expect(footer?.className).toContain('min-h-12')
    // Command palette includes /profile for staff too.
    expect(screen.getByTestId('palette-paths').textContent).toContain(
      '/profile',
    )
    // Staff keep the notification bell + palette destination.
    expect(screen.getByLabelText('الإشعارات')).toBeInTheDocument()
    expect(screen.getByTestId('palette-paths').textContent).toContain(
      '/notifications',
    )
  })

  it('super admin with no org sees platform + حسابي only', async () => {
    renderShell(me(null, true))
    const nav = await screen.findByRole('navigation', {
      name: 'القائمة الرئيسية',
    })
    expect(
      await within(nav).findByRole('link', { name: 'حسابي' }),
    ).toHaveAttribute('href', '/profile')
    expect(within(nav).getByRole('link', { name: 'المنصة' })).toHaveAttribute(
      'href',
      '/platform',
    )
    // No teacher destinations leak in.
    expect(within(nav).queryByRole('link', { name: 'الطلاب' })).toBeNull()
    const paths = screen.getByTestId('palette-paths').textContent ?? ''
    expect(paths).toContain('/profile')
    expect(paths).toContain('/platform')
    expect(paths).not.toContain('/students')
    // Notifications are org-scoped: no bell, no palette dead end.
    expect(screen.queryByLabelText('الإشعارات')).toBeNull()
    expect(paths).not.toContain('/notifications')
  })

  it('student nav is unchanged (home/reports/calendar/حسابي)', async () => {
    renderShell(me('STUDENT'))
    const nav = await screen.findByRole('navigation', {
      name: 'القائمة الرئيسية',
    })
    expect(
      await within(nav).findByRole('link', { name: 'حسابي' }),
    ).toHaveAttribute('href', '/profile')
    expect(within(nav).queryByRole('link', { name: 'الطلاب' })).toBeNull()
    expect(screen.getByTestId('palette-paths').textContent).toContain(
      '/profile',
    )
  })
})
