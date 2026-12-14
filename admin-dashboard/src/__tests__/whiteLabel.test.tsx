/**
 * Phase 22B tests (Vitest + React Testing Library, jsdom) — the
 * backend is mocked at the fetch level with real API shapes:
 * - whiteLabel helpers: login-theme resolution (cinematic only for
 *   the brand org, lamp/branded for others, neutral with no org),
 *   ready themes (heritage green/gold), color fallbacks, logo
 *   resolution, WhatsApp branding.
 * - Login page: ?org=<slug> renders the org's own identity
 *   (branded / lamp / cinematic); no org (or unknown slug) renders
 *   the neutral platform login. The lamp login hides the form until
 *   the cord is pulled.
 * - Public landing page (/o/<slug>): org links, groups + prices,
 *   "احجز مكانك" WhatsApp button; unknown slug shows not-found.
 * - Org identity form: picking the heritage preset fills the
 *   green/gold colors; saving sends the identity PATCH.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import {
  identityFromOrg,
  logoSrc,
  orgColors,
  presetColors,
  resolveLoginTheme,
  type PublicIdentity,
} from '../lib/whiteLabel'
import { buildParentReportText } from '../lib/phase21b'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

function publicIdentity(
  overrides: Partial<PublicIdentity> = {},
): PublicIdentity {
  return {
    id: ORG_ID,
    name: 'مركز النور',
    slug: 'al-nour',
    logo_url: null,
    primary_color: '#1b5e3b',
    accent_color: '#c9a227',
    welcome_line: 'أهلًا بيك في مركز النور',
    theme_preset: 'heritage',
    login_theme: 'branded',
    is_brand_org: false,
    landing_public: true,
    public_links: { whatsapp: 'https://wa.me/201000000000' },
    phone: '01000000000',
    address: 'منطي',
    ...overrides,
  }
}

const ORG = {
  id: ORG_ID,
  name: 'مركز النور',
  slug: 'al-nour',
  phone: '01000000000',
  address: 'منطي',
  subscription_status: 'active',
  settings: {},
  logo_url: null,
  logo_upload_path: null,
  primary_color: '#e8112d',
  accent_color: '#0a0a0c',
  welcome_line: 'أهلًا بيك في مركز النور',
  signature_url: null,
  signature_name: null,
  login_theme: 'branded',
  theme_preset: 'be-brand',
  landing_public: true,
  is_brand_org: false,
  public_links: { whatsapp: 'https://wa.me/201000000000' },
}

const PUBLIC_ORG = {
  organization: publicIdentity(),
  groups: [
    {
      id: 'g1',
      name: 'مجموعة أ',
      grade_level: 'prep2',
      price_piasters: 13000,
    },
    {
      id: 'g2',
      name: 'مجموعة ب',
      grade_level: 'prep1',
      price_piasters: null,
    },
  ],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(opts: {
  loginIdentity?: unknown
  publicOrg?: unknown
  org?: unknown
} = {}) {
  const calls: { url: string; method: string; body?: unknown }[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    let body: unknown
    try {
      body = init?.body ? JSON.parse(String(init.body)) : undefined
    } catch {
      body = undefined
    }
    calls.push({ url, method, body })
    if (url.includes('/public/orgs/') && url.endsWith('/login')) {
      if (opts.loginIdentity === null) return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
      return jsonResponse(opts.loginIdentity ?? { theme: 'branded', organization: publicIdentity() })
    }
    if (url.includes('/public/orgs/')) {
      if (opts.publicOrg === null) return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
      return jsonResponse(opts.publicOrg ?? PUBLIC_ORG)
    }
    if (url.endsWith('/auth/login')) { loggedIn = true; return jsonResponse({ status: 'ok', expires_in: 900 }) }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? jsonResponse(ME_OWNER)
        : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    }
    if (url.includes('/notifications/unread-count')) return jsonResponse({ unread_count: 0 })
    if (url.includes(`/organizations/${ORG_ID}/identity`) && method === 'PATCH') {
      return jsonResponse({ ...(opts.org ?? ORG), ...(body as Record<string, unknown>) })
    }
    if (url.includes(`/organizations/${ORG_ID}/members`)) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes(`/organizations/${ORG_ID}/branches`)) {
      return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
    }
    if (url.includes(`/organizations/${ORG_ID}`)) return jsonResponse(opts.org ?? ORG)
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('whiteLabel helpers', () => {
  it('resolves the login theme: cinematic only for the brand org', () => {
    expect(resolveLoginTheme(null)).toBe('neutral')
    expect(resolveLoginTheme(undefined)).toBe('neutral')
    // Brand org, default theme -> cinematic.
    expect(
      resolveLoginTheme(publicIdentity({ is_brand_org: true })),
    ).toBe('cinematic')
    // Brand org that explicitly chose the lamp keeps the lamp.
    expect(
      resolveLoginTheme(
        publicIdentity({ is_brand_org: true, login_theme: 'lamp' }),
      ),
    ).toBe('lamp')
    // Another org can never resolve to cinematic, even if its
    // stored theme somehow said so.
    expect(
      resolveLoginTheme(
        publicIdentity({ is_brand_org: false, login_theme: 'branded' }),
      ),
    ).toBe('branded')
    expect(
      resolveLoginTheme(
        publicIdentity({ is_brand_org: false, login_theme: 'lamp' }),
      ),
    ).toBe('lamp')
  })

  it('knows the ready themes, heritage is green/gold', () => {
    expect(presetColors('heritage')).toEqual({
      primary: '#1b5e3b',
      accent: '#c9a227',
    })
    expect(presetColors('be-brand')).toEqual({
      primary: '#e8112d',
      accent: '#0a0a0c',
    })
    expect(presetColors('custom')).toBeNull()
    expect(presetColors('nope')).toBeNull()
    expect(presetColors(null)).toBeNull()
  })

  it('falls back to Be Brand red when the org set no colors', () => {
    expect(orgColors(null)).toEqual({ primary: '#2b124c', accent: '#dfb6b2' })
    expect(orgColors(publicIdentity())).toEqual({
      primary: '#1b5e3b',
      accent: '#c9a227',
    })
  })

  it('resolves logo links: hosted as-is, uploads against the API origin', () => {
    expect(logoSrc('https://example.com/logo.png')).toBe(
      'https://example.com/logo.png',
    )
    expect(logoSrc('/api/v1/public/orgs/al-nour/logo')).toBe(
      'http://localhost:8000/api/v1/public/orgs/al-nour/logo',
    )
    expect(logoSrc('/public/orgs/al-nour/logo')).toBe(
      'http://localhost:8000/api/v1/public/orgs/al-nour/logo',
    )
    expect(logoSrc(null)).toBeNull()
  })

  it('brands a manual WhatsApp parent-report message with the org name', () => {
    const t = { parentReportMsg: 'تقرير {name} — الحضور {attendance}٪، متوسط الدرجات {average}٪، المتبقي {balance}. من {org}.', orgFallbackName: 'المنصة التعليمية' }
    const text = buildParentReportText(
      {
        studentName: 'أحمد',
        attendancePct: 90,
        averagePct: 80,
        balanceText: '0 ج.م.',
        orgName: 'مركز النور',
      },
      t as never,
    )
    expect(text).toContain('من مركز النور.')
    // No org given -> neutral fallback, never a blank slot and
    // never the platform brand (Dec 14 identity-leak fix).
    const fallback = buildParentReportText(
      {
        studentName: 'أحمد',
        attendancePct: 90,
        averagePct: 80,
        balanceText: '0 ج.م.',
      },
      t as never,
    )
    expect(fallback).toContain('من المنصة التعليمية.')
    expect(fallback).not.toContain('Be Brand')
  })

  it('picks identity fields out of an org row with safe defaults', () => {
    const ident = identityFromOrg({ ...ORG, primary_color: null } as never)
    expect(ident?.name).toBe('مركز النور')
    expect(ident?.primary_color).toBeNull()
    expect(identityFromOrg(null)).toBeNull()
  })
})

describe('login page: org-aware themes', () => {
  it('renders the branded login for ?org=<slug>', async () => {
    installFetch()
    window.history.pushState({}, '', '/login?org=al-nour')
    render(<App />)
    expect(await screen.findByText('مركز النور')).toBeInTheDocument()
    expect(
      screen.getByText('أهلًا بيك في مركز النور'),
    ).toBeInTheDocument()
    // The cinematic BE BRAND wordmark must NOT appear for another org.
    expect(screen.queryByText('BE BRAND')).not.toBeInTheDocument()
    expect(screen.getByText('يعمل بواسطة Be Brand')).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('01012345678'),
    ).toBeInTheDocument()
  })

  it('renders the cinematic login only for the brand org', async () => {
    installFetch({
      loginIdentity: {
        theme: 'cinematic',
        organization: publicIdentity({ is_brand_org: true }),
      },
    })
    window.history.pushState({}, '', '/login?org=be-brand')
    render(<App />)
    expect(await screen.findByText('BE BRAND')).toBeInTheDocument()
    expect(screen.getByText('Be Brand')).toBeInTheDocument()
  })

  it('renders the neutral platform login with no org', async () => {
    installFetch()
    window.history.pushState({}, '', '/login')
    render(<App />)
    expect(await screen.findByText('تسجيل الدخول')).toBeInTheDocument()
    expect(
      screen.getByText('أهلًا بيك! سجّل دخولك عشان تتابع دروسك ودرجاتك'),
    ).toBeInTheDocument()
    expect(screen.queryByText('BE BRAND')).not.toBeInTheDocument()
  })

  it('renders the neutral login for an unknown org slug', async () => {
    installFetch({ loginIdentity: null })
    window.history.pushState({}, '', '/login?org=no-such-org')
    render(<App />)
    expect(await screen.findByText('تسجيل الدخول')).toBeInTheDocument()
    expect(
      screen.getByText('أهلًا بيك! سجّل دخولك عشان تتابع دروسك ودرجاتك'),
    ).toBeInTheDocument()
  })

  it('lamp login hides the form until the cord is pulled', async () => {
    const user = userEvent.setup()
    installFetch({
      loginIdentity: {
        theme: 'lamp',
        organization: publicIdentity({ login_theme: 'lamp' }),
      },
    })
    window.history.pushState({}, '', '/login?org=al-nour')
    render(<App />)
    expect(await screen.findByText('شدّ اللمبة وادخل')).toBeInTheDocument()
    expect(
      screen.queryByPlaceholderText('01012345678'),
    ).not.toBeInTheDocument()
    // Pull the cord: the light comes on and the form appears.
    // (The bulb and the cord handle are both pull targets; the
    // cord handle carries the visible ↓.)
    await user.click(screen.getByText('↓'))
    expect(await screen.findByText('النور ولّع — أهلًا بيك')).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('01012345678'),
    ).toBeInTheDocument()
    expect(screen.getByText('مركز النور')).toBeInTheDocument()
  })
})

describe('public landing page /o/:slug', () => {
  it('shows links, groups + prices, and the book button', async () => {
    installFetch()
    window.history.pushState({}, '', '/o/al-nour')
    render(<App />)
    expect(await screen.findByText('مركز النور')).toBeInTheDocument()
    expect(screen.getByText('أهلًا بيك في مركز النور')).toBeInTheDocument()
    expect(screen.getByText('مجموعة أ')).toBeInTheDocument()
    // 13000 piasters = 130 EGP per month.
    expect(screen.getByText(/130/)).toBeInTheDocument()
    // A group with no price shows "price on booking".
    expect(screen.getByText('اسأل عن السعر عند الحجز')).toBeInTheDocument()
    // Book CTA is a styled link (no button nested in an anchor).
    const link = screen.getByRole('link', { name: /احجز مكانك/ })
    expect(link.getAttribute('href')).toContain('wa.me/201000000000')
    expect(link.getAttribute('href')).toContain(
      encodeURIComponent('مركز النور'),
    )
    expect(screen.getByText('يعمل بواسطة Be Brand')).toBeInTheDocument()
  })

  it('shows not-found for an unknown slug', async () => {
    installFetch({ publicOrg: null })
    window.history.pushState({}, '', '/o/no-such-org')
    render(<App />)
    expect(
      await screen.findByText('هذه الصفحة غير موجودة أو غير ظاهرة حاليًا.'),
    ).toBeInTheDocument()
  })
})

describe('org identity form', () => {
  it('picking the heritage preset fills green/gold, and saving PATCHes identity', async () => {
    const user = userEvent.setup()
    const { calls } = installFetch()
    render(<App />)
    // Log in as the owner, then open the Organizations page.
    await user.type(
      await screen.findByPlaceholderText('01012345678'),
      'owner@example.com',
    )
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await user.click(await screen.findByRole('link', { name: 'المنظمات' }))
    expect(await screen.findByText('هوية المنظمة')).toBeInTheDocument()
    const preset = screen.getByLabelText('مظهر جاهز بضغطة واحدة')
    await user.selectOptions(preset, 'heritage')
    // Both the color picker and the hex text input now show green.
    expect(screen.getAllByDisplayValue('#1b5e3b').length).toBe(2)
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await screen.findByText('تم حفظ هوية المنظمة.')
    const patch = calls.find(
      (c) => c.url.includes('/identity') && c.method === 'PATCH',
    )
    expect(patch).toBeDefined()
    expect(patch?.body).toMatchObject({
      theme_preset: 'heritage',
      primary_color: '#1b5e3b',
      accent_color: '#c9a227',
    })
  })

  it('shows the lamp theme option and the login preview link', async () => {
    const user = userEvent.setup()
    installFetch()
    render(<App />)
    await user.type(
      await screen.findByPlaceholderText('01012345678'),
      'owner@example.com',
    )
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    await user.click(await screen.findByRole('link', { name: 'المنظمات' }))
    expect(await screen.findByText('هوية المنظمة')).toBeInTheDocument()
    expect(
      screen.getByText('دخول اللمبة (شد اللمبة وادخل)'),
    ).toBeInTheDocument()
    const preview = screen.getByText('معاينة صفحة الدخول ↗')
    expect(preview.closest('a')?.getAttribute('href')).toBe(
      '/login?org=al-nour',
    )
    // The cinematic option is disabled for a non-brand org.
    const cinematic = screen.getByLabelText(
      'سينمائي Be Brand (لمنظمة Be Brand فقط)',
    )
    expect(cinematic).toBeDisabled()
    // The durable-storage note is visible (uploads survive updates).
    expect(
      screen.getAllByText(/تُحفظ بأمان، فلن تضيع عند تحديث التطبيق/)[0],
    ).toBeInTheDocument()
  })
})
