/**
 * Phase H2 — RTL / i18n tests (Vitest + React Testing Library, jsdom).
 *
 * Proves: (1) the language toggle flips document direction AND the
 * strings (react-i18next engine); (2) money/dates format correctly in
 * both languages through Intl; (3) no physical margin/padding classes
 * (ml-/mr-/pl-/pr-) survive in the source — layout uses logical
 * ms-/me-/ps-/pe-/start-/end- classes that flip with direction.
 * True visual screenshot tests need a real browser (Playwright, H5);
 * jsdom cannot render pixels, so direction is asserted on the DOM.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { formatDate, formatDateTime, formatMoney } from '../lib/format'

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
  vi.unstubAllGlobals()
  document.documentElement.dir = 'rtl'
  document.documentElement.lang = 'ar'
})

describe('direction toggle (react-i18next)', () => {
  it('flips dir and strings ar ⇄ en and back', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('01012345678'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' }, { timeout: 5000 })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('ar')

    await user.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr')
    })
    expect(document.documentElement.lang).toBe('en')
    // Phase 17 Step 9: the Dashboard page title itself is localized
    // now (the H2 known gap is closed) — English heading in EN mode,
    // and no Arabic heading survives.
    expect(await screen.findByRole('heading', { name: 'Dashboard' }, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'لوحة التحكم' })).not.toBeInTheDocument()
    // Phase H3: the bottom nav duplicates the sidebar links.
    const sidebarNav = screen.getByRole('navigation', { name: 'Main menu' })
    expect(await within(sidebarNav).findByRole('link', { name: 'Dashboard' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'العربية' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('rtl')
    })
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' }, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument()
  })
})

describe('Intl formatting', () => {
  it('formats money in both languages (Arabic keeps Western digits)', () => {
    // Arabic output is byte-identical to the old hand-built format.
    // (Intl trims a trailing zero: 150.5 not 150.50.)
    expect(formatMoney(29900, 'ar')).toBe('299 ج.م')
    expect(formatMoney(15050, 'ar')).toBe('150.5 ج.م')
    expect(formatMoney(0, 'ar')).toBe('0 ج.م')
    expect(formatMoney(29900, 'en')).toBe('EGP\u00a0299')
    expect(formatMoney(15050, 'en')).toBe('EGP\u00a0150.5')
  })

  it('formats dates in both languages', () => {
    // Intl inserts U+200F (right-to-left mark) around the slashes in
    // Arabic dates — the exact string includes those marks.
    expect(formatDate('2026-12-08T10:00:00Z', 'ar')).toBe('08‏/12‏/2026')
    expect(formatDate('2026-12-08T10:00:00Z', 'en')).toBe('Dec 8, 2026')
    // Arabic datetime uses Western digits (consistent with money/marks)
    // and the Arabic AM/PM marker. 08:00 UTC is AM in both UTC and
    // Cairo (+2 = 10:00) — the test must not depend on the runner's
    // timezone (10:00 UTC is PM in Cairo and used to fail locally).
    const arDateTime = formatDateTime('2026-12-08T08:00:00Z', 'ar')
    expect(arDateTime).toContain('2026')
    expect(arDateTime).toContain('ص')
    expect(formatDateTime('2026-12-08T08:00:00Z', 'en')).toContain('Dec 8, 2026')
  })
})

describe('logical spacing guard', () => {
  it('has no physical ml-/mr-/pl-/pr- classes in the source', () => {
    // Read the page/component/lib sources as raw text (Vite glob) and
    // fail on any physical margin/padding class — layout must use
    // logical ms-/me-/ps-/pe-, which flip automatically with dir.
    // Lines inside an `ltr` container (Latin/number content forced
    // LTR) are exempt.
    const sources = import.meta.glob(
      ['../pages/*.tsx', '../components/*.tsx', '../lib/*.ts', '../lib/*.tsx'],
      { query: '?raw', import: 'default', eager: true },
    ) as Record<string, string>
    const physical = /\b(ml|mr|pl|pr)-[0-9]+/
    const offenders: string[] = []
    for (const [path, text] of Object.entries(sources)) {
      text.split('\n').forEach((line, i) => {
        if (!line.includes('ltr') && physical.test(line)) {
          offenders.push(`${path}:${i + 1}: ${line.trim()}`)
        }
      })
    }
    expect(offenders).toEqual([])
  })
})
