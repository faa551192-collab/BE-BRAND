/**
 * Phase 1 (structure/navigation): one NAV definition drives the
 * drawer, desktop sidebar and mobile dock for every role.
 *
 * Covers the gaps the audit found: parent drawer/dock order drift,
 * the super-admin-with-no-org single-item dock, the assistant dock
 * missing finance, a super admin with an org seeing two
 * destinations for the same Platform page, drawer Escape/backdrop/
 * focus behaviour, the close button overlapping the drawer header,
 * aria-current agreement between drawer and dock, and short dock
 * labels that fit 360px in English as well as Arabic.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Layout from '../components/Layout'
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

function renderShell(
  role: Role | null,
  { superAdmin = false, path = '/' }: { superAdmin?: boolean; path?: string } = {},
) {
  const me: Me = {
    id: 'user-1',
    email: 'user@example.com',
    full_name: 'مستخدم تجريبي',
    is_super_admin: superAdmin,
    memberships: role ? [{ organization_id: ORG_ID, role }] : [],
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
          <MemoryRouter initialEntries={[path]}>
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

async function dockLinks(): Promise<Array<[string, string | null]>> {
  const dock = await screen.findByRole('navigation', { name: 'التنقل السريع' })
  return within(dock)
    .getAllByRole('link')
    .map((a) => [a.textContent?.trim() ?? '', a.getAttribute('href')])
}

async function drawerLinks(): Promise<Array<[string, string | null]>> {
  const nav = await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })
  return within(nav)
    .getAllByRole('link')
    .map((a) => [a.textContent?.trim() ?? '', a.getAttribute('href')])
}

describe('phase 1 nav per role', () => {
  beforeEach(() => localStorage.clear())

  it('owner: five short-label dock items, full drawer, no platform item', async () => {
    renderShell('ORGANIZATION_OWNER')
    expect(await dockLinks()).toEqual([
      ['الرئيسية', '/'],
      ['طلاب', '/students'],
      ['مجموعات', '/groups'],
      ['حضور', '/attendance'],
      ['الامتحانات', '/exams'],
    ])
    const drawer = await drawerLinks()
    const hrefs = drawer.map(([, h]) => h)
    for (const href of ['/finance', '/subscription', '/organizations', '/smart', '/profile'])
      expect(hrefs).toContain(href)
    expect(hrefs).not.toContain('/platform')
    expect(hrefs).not.toContain('/teacher')
  })

  it('admin: same dock as owner', async () => {
    renderShell('ADMIN')
    expect((await dockLinks()).map(([, h]) => h)).toEqual([
      '/',
      '/students',
      '/groups',
      '/attendance',
      '/exams',
    ])
  })

  it('teacher: dock five, drawer has no finance/subscription/teacher-hub duplicate', async () => {
    renderShell('TEACHER')
    expect((await dockLinks()).map(([, h]) => h)).toEqual([
      '/',
      '/students',
      '/groups',
      '/attendance',
      '/exams',
    ])
    const hrefs = (await drawerLinks()).map(([, h]) => h)
    expect(hrefs).not.toContain('/finance')
    expect(hrefs).not.toContain('/subscription')
    expect(hrefs).not.toContain('/teacher')
    expect(hrefs).toContain('/homework')
  })

  it('assistant: finance takes the groups slot in the dock, groups stays in drawer', async () => {
    renderShell('ASSISTANT')
    expect(await dockLinks()).toEqual([
      ['الرئيسية', '/'],
      ['طلاب', '/students'],
      ['حضور', '/attendance'],
      ['الامتحانات', '/exams'],
      ['مالية', '/finance'],
    ])
    const hrefs = (await drawerLinks()).map(([, h]) => h)
    expect(hrefs).toContain('/groups')
    expect(hrefs).toContain('/finance')
  })

  it('parent: drawer and dock agree on destinations and order', async () => {
    renderShell('PARENT', { path: '/reports' })
    expect(await dockLinks()).toEqual([
      ['أولادي', '/'],
      ['تقارير', '/reports'],
      ['تقويم', '/calendar'],
      ['حسابي', '/profile'],
    ])
    expect(await drawerLinks()).toEqual([
      ['أولادي', '/'],
      ['التقارير', '/reports'],
      ['التقويم', '/calendar'],
      ['حسابي', '/profile'],
    ])
    // aria-current agrees between the two surfaces.
    const dock = screen.getByRole('navigation', { name: 'التنقل السريع' })
    expect(within(dock).getByRole('link', { name: 'تقارير' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByRole('link', { name: 'التقارير' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('student: sections in dock, sections+reports+calendar+profile in drawer', async () => {
    renderShell('STUDENT')
    expect((await dockLinks()).map(([, h]) => h)).toEqual([
      '/',
      '/?section=learn',
      '/?section=exams',
      '/?section=account',
      '/profile',
    ])
    expect((await drawerLinks()).map(([, h]) => h)).toEqual([
      '/',
      '/?section=learn',
      '/?section=exams',
      '/?section=account',
      '/reports',
      '/calendar',
      '/profile',
    ])
  })

  it('super admin with no org: dock is platform + account, never a single item', async () => {
    renderShell(null, { superAdmin: true })
    expect(await dockLinks()).toEqual([
      ['منصة', '/platform'],
      ['حسابي', '/profile'],
    ])
    expect(await drawerLinks()).toEqual([
      ['المنصة', '/platform'],
      ['حسابي', '/profile'],
    ])
  })

  it('super admin with an org: owner home first, platform its own drawer item', async () => {
    // Dec 15 («فين ال ui»): home used to BE the platform page for a
    // super admin, hiding the v7 owner home. Now the membership
    // wins: home = لوحة التحكم, «المنصة» = /platform in the drawer.
    renderShell('ORGANIZATION_OWNER', { superAdmin: true, path: '/platform' })
    const drawer = await drawerLinks()
    expect(drawer[0]).toEqual(['لوحة التحكم', '/'])
    expect(drawer.filter(([, h]) => h === '/platform')).toEqual([
      ['المنصة', '/platform'],
    ])
    const dock = await dockLinks()
    expect(dock[0]).toEqual(['الرئيسية', '/'])
    expect(dock.map(([, h]) => h)).not.toContain('/platform')
    // On /platform the drawer platform item is aria-current, home is not.
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByRole('link', { name: 'المنصة' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(
      within(nav).getByRole('link', { name: 'لوحة التحكم' }),
    ).not.toHaveAttribute('aria-current')
  })

  it('aria-current: exactly one active item per surface on a dock page', async () => {
    renderShell('ORGANIZATION_OWNER', { path: '/students' })
    const dock = await screen.findByRole('navigation', { name: 'التنقل السريع' })
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    for (const surface of [dock, nav]) {
      const current = within(surface)
        .getAllByRole('link')
        .filter((a) => a.getAttribute('aria-current') === 'page')
      expect(current).toHaveLength(1)
    }
    expect(within(dock).getByRole('link', { name: 'طلاب' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('English dock labels are the short forms that fit 360px', async () => {
    const user = userEvent.setup()
    renderShell('ORGANIZATION_OWNER')
    await dockLinks()
    await user.click(screen.getByRole('button', { name: 'English' }))
    const dock = await screen.findByRole('navigation', { name: 'Quick navigation' })
    await waitFor(() => {
      expect(
        within(dock)
          .getAllByRole('link')
          .map((a) => a.textContent?.trim()),
      ).toEqual(['Home', 'Students', 'Groups', 'Attend', 'Exams'])
    })
  })
})

describe('phase 1 mobile drawer behaviour', () => {
  beforeEach(() => localStorage.clear())

  it('opens as a modal dialog, close button in flow, Escape closes and refocuses', async () => {
    const user = userEvent.setup()
    renderShell('TEACHER')
    const menuButton = await screen.findByRole('button', { name: 'فتح القائمة' })
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    await user.click(menuButton)
    const dialog = await screen.findByRole('dialog', { name: 'القائمة الرئيسية' })
    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    expect(document.body.style.overflow).toBe('hidden')
    const close = within(dialog).getByRole('button', { name: 'إغلاق القائمة' })
    // In-flow header button — it used to float over the app name.
    expect(close.className).not.toContain('absolute')
    expect(document.activeElement).toBe(close)
    // Quick search is reachable on phones through the drawer.
    expect(within(dialog).getByRole('button', { name: 'بحث سريع' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'القائمة الرئيسية' })).toBeNull(),
    )
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(menuButton)
  })

  it('backdrop tap closes the drawer', async () => {
    const user = userEvent.setup()
    renderShell('PARENT')
    await user.click(await screen.findByRole('button', { name: 'فتح القائمة' }))
    const dialog = await screen.findByRole('dialog', { name: 'القائمة الرئيسية' })
    const backdrop = dialog.parentElement?.querySelector('.bb-drawer-backdrop')
    expect(backdrop).not.toBeNull()
    await user.click(backdrop as Element)
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'القائمة الرئيسية' })).toBeNull(),
    )
  })
})
