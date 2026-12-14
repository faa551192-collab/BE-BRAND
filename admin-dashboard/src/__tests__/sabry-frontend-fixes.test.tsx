/**
 * Sabry live-test frontend fixes (Dec 15):
 * 1. invisible export/import (secondary buttons in the purple hero)
 * 2. duplicate error messages + skeleton/loading duplication
 * 3. generic validation messages -> field-specific API errors
 * 4. branding truncation in the shell
 * 5. sidebar active state wrong/missing
 */
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Layout from '../components/Layout'
import { SkeletonRows } from '../components/ui'
import { AuthProvider } from '../lib/auth'
import { api, ApiError } from '../lib/api'
import { apiErrorLabel, LanguageProvider } from '../lib/i18n'
import { arStrings } from '../lib/strings-ar'
import { enStrings } from '../lib/strings-en'
import { NAV, navActiveOverride, type NavCtx } from '../lib/nav'
import { ThemeProvider } from '../lib/theme'
import type { Me, Role } from '../lib/types'

const css = readFileSync('src/index.css', 'utf-8') as string

describe('1. hero secondary controls are visible', () => {
  it('solid-surface controls in a hero keep ink text (not hero white)', () => {
    // .bb-hero .text-text paints white; a secondary button is
    // bg-surface (white) + text-text, so without this rule the
    // export/import labels were white-on-white.
    expect(css).toMatch(/\.bb-hero \.bg-surface \{ color: var\(--text\); \}/)
    expect(css).toMatch(
      /\.bb-hero \.ui-button\.bg-transparent:hover \{ color: var\(--text\); \}/,
    )
  })
})

describe('2. no duplicate error / loading announcements', () => {
  it('SkeletonRows announces loading exactly once', () => {
    const { container } = render(
      <LanguageProvider>
        <SkeletonRows rows={2} />
      </LanguageProvider>,
    )
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-label', arStrings.loading)
    // No sr-only twin repeating the same word.
    expect(container.textContent).not.toContain(arStrings.loading)
  })

  it('no page sets an inline form error AND toasts the same message', () => {
    for (const file of [
      'src/pages/Groups.tsx',
      'src/pages/Attendance.tsx',
      'src/pages/Exams.tsx',
      'src/pages/Finance.tsx',
      'src/pages/Homework.tsx',
      'src/pages/Lessons.tsx',
      'src/pages/Students.tsx',
    ]) {
      const src = readFileSync(file, 'utf-8') as string
      expect(src, file).not.toMatch(
        /setFormError\((?:message|t\.exportFailed)\)\s*\n\s*toast\.error\(/,
      )
      expect(src, file).not.toMatch(
        /setFormError\(err instanceof Error[^\n]*\n\s*toast\.error\(err instanceof Error/,
      )
    }
  })
})

describe('3. field-specific validation errors', () => {
  it('Arabic UI names the field and the reason', () => {
    expect(apiErrorLabel(arStrings, 'full_name: Field required')).toContain(
      arStrings.fullNameLabel,
    )
    expect(apiErrorLabel(arStrings, 'full_name: Field required')).not.toBe(
      arStrings.unknownError,
    )
    const short = apiErrorLabel(
      arStrings,
      'password: String should have at least 8 characters',
    )
    expect(short).toContain(arStrings.password)
    expect(short).toContain('8')
    const both = apiErrorLabel(
      arStrings,
      'email: value is not a valid email address; phone_number: Field required',
    )
    expect(both).toContain(arStrings.email)
    expect(both).toContain(arStrings.phone)
  })

  it('English UI keeps the exact API reason', () => {
    expect(
      apiErrorLabel(enStrings, 'email: value is not a valid email address'),
    ).toBe('Email: value is not a valid email address')
  })

  it('api() preserves 422 details and composes field: reason', async () => {
    const details = [
      { loc: ['body', 'full_name'], msg: 'Field required', type: 'missing' },
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 'validation_error', message: 'Validation failed.', details },
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    const err = await api('/students').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('full_name: Field required')
    expect((err as ApiError).details).toEqual(details)
    vi.unstubAllGlobals()
  })
})

const ORG_ID = '11111111-1111-1111-1111-111111111111'
const LONG_ORG = 'مركز بي براند لتعليم اللغة الإنجليزية للمرحلة الإعدادية بشبرا الخيمة'

function renderShell(role: Role, path = '/') {
  const me: Me = {
    id: 'user-1',
    email: 'user@example.com',
    full_name: 'مستخدم تجريبي',
    is_super_admin: false,
    memberships: [{ organization_id: ORG_ID, role }],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/me'))
        return new Response(JSON.stringify(me), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url.includes('/notifications/unread-count'))
        return new Response(JSON.stringify({ unread_count: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url.includes('/announcements/active'))
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url.includes(`/organizations/${ORG_ID}`))
        return new Response(
          JSON.stringify({
            id: ORG_ID,
            name: LONG_ORG,
            slug: 'be-brand',
            phone: null,
            address: null,
            subscription_status: 'active',
            settings: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      return new Response(
        JSON.stringify({ error: { code: 'not_found', message: 'nf' } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      )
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

describe('4+5. branding wrap and sidebar active state', () => {
  beforeEach(() => localStorage.clear())

  it('long org name wraps (2 lines) with full title, never ellipsis-only', async () => {
    renderShell('ORGANIZATION_OWNER', '/students')
    const nav = await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })
    const brands = await screen.findAllByTitle(LONG_ORG)
    const brand = brands.find((el) => el.className.includes('line-clamp'))!
    expect(brand.className).not.toContain('truncate')
    expect(brand.className).toContain('[-webkit-line-clamp:2]')
    // Active item: exactly one aria-current, unmistakable purple pill.
    const current = within(nav)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAttribute('href', '/students')
    expect(current[0].className).toContain('bg-accent')
    expect(current[0].className).toContain('text-on-accent')
  })

  it('profile page: one aria-current in the sidebar (no footer twin)', async () => {
    renderShell('ORGANIZATION_OWNER', '/profile')
    const nav = await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })
    const current = within(nav)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAttribute('href', '/profile')
  })
})

describe('5. active mapping for routes with no nav item', () => {
  const ctx = (over: Partial<NavCtx>): NavCtx => ({
    canManageOrg: true,
    canSeeFinance: true,
    isTeacher: false,
    isAssistant: false,
    isStudent: false,
    isParent: false,
    isSuperAdmin: false,
    superNoOrg: false,
    ...over,
  })
  const item = (id: string) => NAV.find((i) => i.id === id)!

  it('staff watching a lesson: Lessons is active', () => {
    expect(navActiveOverride(item('lessons'), ctx({}), '/watch/abc', 'overview')).toBe(true)
    expect(navActiveOverride(item('dashboard'), ctx({}), '/watch/abc', 'overview')).toBe(false)
  })

  it('student watching / homework: learn section is active', () => {
    const student = ctx({ isStudent: true })
    expect(navActiveOverride(item('student-learn'), student, '/watch/abc', 'overview')).toBe(true)
    expect(navActiveOverride(item('student-learn'), student, '/homework', 'overview')).toBe(true)
    expect(navActiveOverride(item('student-overview'), student, '/watch/abc', 'overview')).toBe(false)
  })

  it('parent watching / homework: home is active', () => {
    const parent = ctx({ isParent: true })
    expect(navActiveOverride(item('dashboard'), parent, '/watch/abc', 'overview')).toBe(true)
    expect(navActiveOverride(item('dashboard'), parent, '/homework', 'overview')).toBe(true)
  })
})
