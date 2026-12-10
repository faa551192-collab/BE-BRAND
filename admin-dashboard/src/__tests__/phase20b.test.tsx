/**
 * Swiss Daylight retheme tests (Phase 20B, Vitest + React Testing
 * Library, jsdom). The backend is mocked at the fetch level — these
 * tests prove the scope switch in Layout: a teacher/admin shell gets
 * the `.admin-daylight` scope (cream + red + roomier spacing) and
 * never the cinema scope, while a student/parent shell keeps the
 * `.student-cinema` scope and never gets the daylight scope; plus
 * static guards that the token values themselves are the Swiss
 * Daylight ones (cream background, white surface, #111111 text, red
 * #e8112d as the sole accent, no indigo anywhere) and that the
 * student cinema block is untouched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from '../App'
// Static guards read the real files from disk. @types/node is not
// installed (tsconfig "types" is vitest-only), so this import has no
// types — the @ts-expect-error below is load-bearing, not cosmetic.
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_TEACHER = {
  id: 'user-2',
  email: 'teacher@example.com',
  full_name: 'معلم',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'TEACHER' }],
}

const ME_STUDENT = {
  id: 'user-4',
  email: 'student@example.com',
  full_name: 'أحمد محمد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'STUDENT' }],
}

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'active',
  settings: {},
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(me: typeof ME_TEACHER | typeof ME_STUDENT) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/auth/me')) return jsonResponse(me)
      if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
      return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
    }),
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.dir = 'rtl'
  document.documentElement.lang = 'ar'
})

describe('Swiss Daylight scope (Phase 20B)', () => {
  it('teacher shell gets .admin-daylight and never .student-cinema', async () => {
    window.history.pushState({}, '', '/')
    installFetch(ME_TEACHER)
    render(<App />)
    // Sidebar nav only renders inside Layout, after auth resolves.
    // (Two <nav>s exist — sidebar + bottom nav — so name it.)
    await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })

    expect(document.querySelector('.admin-daylight')).not.toBeNull()
    expect(document.querySelector('.student-cinema')).toBeNull()
  })

  it('student shell keeps .student-cinema and never gets .admin-daylight', async () => {
    // /reports renders inside Layout (unlike the student home, which
    // renders outside it) — so this exercises the cinema branch.
    window.history.pushState({}, '', '/reports')
    installFetch(ME_STUDENT)
    render(<App />)
    await screen.findByRole('navigation', { name: 'القائمة الرئيسية' })

    expect(document.querySelector('.student-cinema')).not.toBeNull()
    expect(document.querySelector('.admin-daylight')).toBeNull()
  })

  it('tokens are Swiss Daylight: cream, white, #111111, red sole accent, no indigo', () => {
    // Vitest runs with cwd = the dashboard package dir.
    const css = readFileSync('src/index.css', 'utf8')
    // Light (default) tokens.
    expect(css).toContain('--background: #f5f2eb;')
    expect(css).toContain('--surface: #ffffff;')
    expect(css).toContain('--text: #111111;')
    expect(css).toContain('--accent: #e8112d;')
    expect(css).toContain('--accent-soft: #fcecef;')
    // Dark variant: warm charcoal + red, never slate/indigo.
    expect(css).toContain('--background: #171512;')
    expect(css).toContain('--accent: #ff4d61;')
    // No indigo/blue token value anywhere except the comment that
    // documents the removal.
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(withoutComments).not.toMatch(/#4f46e5|#818cf8|#6366f1|#4338ca|#eef2ff/)
    // (Not a bare /slate/ — "translateY" contains it. Check real
    // Tailwind slate utilities and the word indigo instead.)
    expect(withoutComments).not.toMatch(/\bindigo\b|slate-[0-9]/)
    // The student cinema block is untouched: near-black + red.
    expect(css).toContain('.student-cinema {')
    expect(css).toContain('--background: #0a0a0c;')
    expect(css).toContain('--accent: #e8112d;')
    // PWA chrome matches the daylight theme, not indigo.
    const viteConfig = readFileSync('vite.config.ts', 'utf8')
    expect(viteConfig).toContain("theme_color: '#f5f2eb'")
    expect(viteConfig).not.toContain('#4f46e5')
  })
})
