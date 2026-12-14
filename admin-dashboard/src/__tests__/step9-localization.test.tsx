/**
 * Phase 17 Step 9 — localization tests (Vitest + React Testing Library).
 *
 * Proves: (1) no hardcoded Arabic UI string survives in the source
 * outside the i18n tables — a guard test scans pages/components/lib as
 * raw text and fails on any Arabic letter that is not the intentional
 * Arabic currency unit `ج.م`; (2) key pages render their titles and
 * subtitles in English in LTR mode and in Arabic in RTL mode.
 *
 * Intentionally Arabic-only: `format.ts` and `Subscription.tsx` use
 * `ج.م` as the Arabic-locale currency unit (the English side renders
 * `EGP`) — see docs/PHASE17_STEP9_LOCALIZATION.md. User data (student,
 * group and lesson names, fee descriptions) is content, not UI, and is
 * rendered as stored — the guard only sees source literals, so it
 * cannot flag data.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

const ORG = { id: ORG_ID, name: 'Center A', slug: 'center-a' }

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function installFetch() {
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) return loggedIn ? jsonResponse(ME_OWNER) : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(ORG)
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    if (url.includes('/teacher/hub')) {
      return jsonResponse({
        business: {
          expected_piasters: 0,
          collected_piasters: 0,
          remaining_piasters: 0,
          paid_students: 0,
          unpaid_students: 0,
          per_group: [],
          top_unpaid: [],
        },
        today_sessions: [],
        unscheduled_groups: [],
        alerts: { late_payers: [], many_absences: [] },
        needs_follow_up: [],
        pending_homework: { count: 0, items: [] },
        week_summary: {
          week_start: '2026-12-05',
          week_end: '2026-12-11',
          sessions: 0,
          attendance_rate_pct: null,
          collected_piasters: 0,
        },
        assistants: [],
      })
    }
    if (url.includes('/students')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/finance/arrears')) {
      return jsonResponse({ items: [], total: 0, total_outstanding: 0, page: 1, per_page: 20 })
    }
    if (url.includes('/fees')) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
  })
  vi.stubGlobal('fetch', fetchMock)
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.documentElement.dir = 'rtl'
  document.documentElement.lang = 'ar'
})

async function loginAsOwner() {
  const user = userEvent.setup()
  render(<App />)
  await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
  expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument()
  return user
}

describe('hardcoded-Arabic guard', () => {
  it('has no Arabic literal in the source outside the i18n tables except the ج.م currency unit', () => {
    // Read the page/component/lib sources as raw text (Vite glob) —
    // same pattern as the H2 physical-class guard. Comments are
    // stripped first (Arabic in a code comment is documentation, not
    // a rendered string); the i18n tables themselves are excluded.
    const sources = import.meta.glob(
      ['../pages/*.tsx', '../components/*.tsx', '../components/ui/*.tsx', '../lib/*.ts', '../lib/*.tsx', '../App.tsx', '../main.tsx'],
      { query: '?raw', import: 'default', eager: true },
    ) as Record<string, string>
    // No /g flag: RegExp.test with /g is stateful (lastIndex) and
    // would skip lines after a match.
    const arabicRun = /[\u0600-\u06FF]/
    const offenders: string[] = []
    for (const [path, text] of Object.entries(sources)) {
      if (path.endsWith('lib/i18n.tsx')) continue
      // Perf pass: string tables split into their own files.
      if (path.endsWith('lib/strings-ar.ts')) continue
      if (path.endsWith('lib/strings-en.ts')) continue
      // Phase 23A: lib/dictionary.ts is a data table (EN->AR wordlist),
      // same category as the i18n tables — not hardcoded UI strings.
      if (path.endsWith('lib/dictionary.ts')) continue
      let inBlock = false
      text.split('\n').forEach((rawLine, i) => {
        let line = rawLine
        if (inBlock) {
          if (line.includes('*/')) {
            inBlock = false
            line = line.split('*/', 2)[1] ?? ''
          } else {
            return
          }
        }
        if (line.includes('/*')) {
          if (!line.includes('*/')) inBlock = true
          line = line.replace(/\/\*.*?\*\//g, '').split('/*')[0]
        }
        if (line.includes('//')) line = line.split('//', 1)[0]
        if (line.trim().startsWith('*')) return
        // ج.م is the Arabic-locale currency unit (format.ts,
        // Subscription.tsx) — strip it before scanning; any Arabic
        // letter left after that is a hardcoded UI string.
        line = line.replaceAll('ج.م', '')
        // Arabic comma as a list separator (CheatingFlagsPanel peer
        // names) is punctuation, not a UI string.
        line = line.replaceAll('،', '')
        // Phase 23B: Arabic CSV/vCard header aliases in phase23b.ts are
        // PARSING data (recognizing teachers' exported files), not
        // rendered UI text.
        if (/'[^']+':\s*'(full_name|phone|parent_phone|code)'/.test(line)) return
        if (arabicRun.test(line)) {
          offenders.push(`${path}:${i + 1}: ${rawLine.trim()}`)
        }
      })
    }
    expect(offenders).toEqual([])
  })
})

describe('page titles localize ar ⇄ en', () => {
  const pages = [
    {
      route: '/',
      navAr: 'لوحة التحكم',
      headingAr: 'لوحة التحكم',
      headingEn: 'Dashboard',
      subtitleEn: "your groups, today's attendance",
    },
    {
      route: '/students',
      navAr: 'الطلاب',
      headingAr: 'الطلاب',
      headingEn: 'Students',
      subtitleEn: 'Search your students, and add or edit their details',
    },
    {
      route: '/homework',
      navAr: 'الواجبات',
      headingAr: 'الواجبات',
      headingEn: 'Homework',
      subtitleEn: 'Create homework and grade student submissions',
    },
    {
      route: '/lessons',
      navAr: 'الدروس',
      headingAr: 'الدروس',
      headingEn: 'Lessons',
      subtitleEn: 'Lesson videos for your groups',
    },
  ] as const

  it.each(pages)(
    'renders $headingEn in English and $headingAr in Arabic ($route)',
    async ({ route, navAr, headingAr, headingEn, subtitleEn }) => {
      installFetch()
      const user = await loginAsOwner()
      if (route !== '/') {
        const sidebarNav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
        await user.click(await within(sidebarNav).findByRole('link', { name: navAr }))
        expect(await screen.findByRole('heading', { name: headingAr }, { timeout: 5000 })).toBeInTheDocument()
      }

      await user.click(screen.getByRole('button', { name: 'English' }))
      await waitFor(() => {
        expect(document.documentElement.dir).toBe('ltr')
      })
      expect(await screen.findByRole('heading', { name: headingEn }, { timeout: 5000 })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: headingAr })).not.toBeInTheDocument()
      expect(screen.getAllByText(subtitleEn, { exact: false }).length).toBeGreaterThan(0)

      await user.click(screen.getByRole('button', { name: 'العربية' }))
      await waitFor(() => {
        expect(document.documentElement.dir).toBe('rtl')
      })
      expect(await screen.findByRole('heading', { name: headingAr }, { timeout: 5000 })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: headingEn })).not.toBeInTheDocument()
    },
  )
})
