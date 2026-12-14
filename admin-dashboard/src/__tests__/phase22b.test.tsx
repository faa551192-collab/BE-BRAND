/**
 * Phase 22B tests (Vitest + React Testing Library, jsdom) — the
 * backend is mocked at the fetch level with real API shapes:
 * - whiteLabel helpers: login-theme resolution (cinematic ONLY for
 *   the brand org, lamp, branded, neutral with no org), preset
 *   colors, logo resolution (hosted link wins, uploaded file
 *   resolves to the public logo endpoint), identityFromOrg.
 * - Login page: neutral (no org), cinematic (brand org), branded
 *   (another org), lamp (pull the cord and the form appears), and
 *   the /o/:slug/login route.
 * - Public landing page (/o/:slug): links, groups + prices in EGP,
 *   "book your place" wa.me link under the org name, hidden page.
 * - Branded print header + teacher signature.
 * - Parent report WhatsApp text carries the org name (not a
 *   hardcoded "Be Brand").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { OrgBrandHeader, OrgSignature } from '../components/OrgBrandHeader'
import {
  identityFromOrg,
  logoSrc,
  orgColors,
  presetColors,
  resolveLoginTheme,
  type PublicIdentity,
} from '../lib/whiteLabel'
import { buildParentReportText } from '../lib/phase21b'
import type { StringsSubset } from '../lib/i18n'
import type { Organization } from '../lib/types'

const T_AR: StringsSubset<'parentReportMsg' | 'orgFallbackName'> = {
  parentReportMsg:
    'تقرير {name} — الحضور {attendance}٪، متوسط الدرجات {average}٪، المتبقي {balance}. من {org}.',
  orgFallbackName: 'المنصة التعليمية',
}

function identity(overrides: Partial<PublicIdentity>): PublicIdentity {
  return {
    id: 'org-1',
    name: 'سنتر النور',
    slug: 'center',
    logo_url: null,
    primary_color: null,
    accent_color: null,
    welcome_line: 'أهلًا بيك في سنتر النور',
    theme_preset: null,
    login_theme: 'branded',
    is_brand_org: false,
    landing_public: true,
    public_links: {},
    phone: '01155795190',
    address: 'شبرا الخيمة',
    ...overrides,
  }
}

const BRAND_IDENTITY = identity({
  name: 'Be Brand',
  slug: 'be-brand',
  login_theme: 'cinematic',
  is_brand_org: true,
  primary_color: '#e8112d',
  welcome_line: null,
})

const LAMP_IDENTITY = identity({
  slug: 'lamp-center',
  login_theme: 'lamp',
})

const CENTER_IDENTITY = identity({
  slug: 'center',
  logo_url: 'https://example.com/logo.png',
  primary_color: '#1b5e3b',
  accent_color: '#c9a227',
  theme_preset: 'heritage',
  public_links: {
    whatsapp: 'https://wa.me/201155795190',
    facebook: 'https://facebook.com/noor',
    phone: '01155795190',
    location: 'شبرا الخيمة',
  },
})

const CENTER_PUBLIC = {
  organization: CENTER_IDENTITY,
  groups: [
    {
      id: 'g1',
      name: 'أولى إعدادي — السبت',
      grade_level: 'prep1',
      price_piasters: 15000,
    },
    {
      id: 'g2',
      name: 'تالتة إعدادي — الأحد',
      grade_level: 'prep3',
      price_piasters: null,
    },
  ],
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/auth/me')) {
      return jsonResponse(
        { error: { code: 'unauthorized', message: 'Authentication required.' } },
        401,
      )
    }
    if (url.includes('/public/orgs/be-brand/login')) {
      return jsonResponse({ theme: 'cinematic', organization: BRAND_IDENTITY })
    }
    if (url.includes('/public/orgs/lamp-center/login')) {
      return jsonResponse({ theme: 'lamp', organization: LAMP_IDENTITY })
    }
    if (url.includes('/public/orgs/center/login')) {
      return jsonResponse({ theme: 'branded', organization: CENTER_IDENTITY })
    }
    if (url.includes('/public/orgs/center')) {
      return jsonResponse(CENTER_PUBLIC)
    }
    if (url.includes('/public/orgs/')) {
      return jsonResponse(
        { error: { code: 'not_found', message: 'Organization not found.' } },
        404,
      )
    }
    return jsonResponse(
      { error: { code: 'not_found', message: 'not found' } },
      404,
    )
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// --- pure helpers -----------------------------------------------------------

describe('whiteLabel helpers', () => {
  it('resolves the login theme: neutral / cinematic / branded / lamp', () => {
    expect(resolveLoginTheme(null)).toBe('neutral')
    expect(resolveLoginTheme(undefined)).toBe('neutral')
    // The brand org gets the cinematic login unless it chose lamp.
    expect(resolveLoginTheme(BRAND_IDENTITY)).toBe('cinematic')
    expect(
      resolveLoginTheme({ ...BRAND_IDENTITY, login_theme: 'lamp' }),
    ).toBe('lamp')
    // Any other org never gets cinematic — it fails closed to branded.
    expect(
      resolveLoginTheme({ ...CENTER_IDENTITY, login_theme: 'cinematic' }),
    ).toBe('branded')
    expect(resolveLoginTheme(CENTER_IDENTITY)).toBe('branded')
    expect(resolveLoginTheme(LAMP_IDENTITY)).toBe('lamp')
  })

  it('resolves org colors: explicit wins, else Be Brand defaults', () => {
    expect(orgColors(CENTER_IDENTITY)).toEqual({
      primary: '#1b5e3b',
      accent: '#c9a227',
    })
    expect(orgColors(identity({}))).toEqual({
      primary: '#2b124c',
      accent: '#dfb6b2',
    })
  })

  it('resolves one-click theme presets', () => {
    expect(presetColors('heritage')).toEqual({
      primary: '#1b5e3b',
      accent: '#c9a227',
    })
    expect(presetColors('ocean')).toEqual({
      primary: '#0c4a6e',
      accent: '#38bdf8',
    })
    expect(presetColors('custom')).toBeNull()
    expect(presetColors(null)).toBeNull()
  })

  it('resolves logos: hosted link as-is, upload path to the endpoint', () => {
    expect(logoSrc('https://example.com/logo.png')).toBe(
      'https://example.com/logo.png',
    )
    expect(logoSrc(null)).toBeNull()
    // Regression (Dec 11 live 404): the /api/v1 mount prefix must
    // survive resolution — and a legacy prefix-less path is healed.
    expect(logoSrc('/api/v1/public/orgs/center/logo')).toBe(
      'http://localhost:8000/api/v1/public/orgs/center/logo',
    )
    expect(logoSrc('/public/orgs/center/logo')).toBe(
      'http://localhost:8000/api/v1/public/orgs/center/logo',
    )
  })

  it('identityFromOrg: hosted logo wins, upload path resolves', () => {
    const org = {
      id: 'o1',
      name: 'سنتر النور',
      slug: 'center',
      phone: null,
      address: null,
      subscription_status: 'trial',
      settings: {},
      logo_url: null,
      logo_upload_path: 'org-logos/o1/logo.png',
      primary_color: null,
      accent_color: null,
      welcome_line: null,
      signature_url: null,
      signature_name: 'أحمد',
      login_theme: 'branded',
      theme_preset: null,
      landing_public: true,
      is_brand_org: false,
      public_links: {},
    } as Organization
    const ident = identityFromOrg(org)
    expect(ident?.logo_url).toBe('/api/v1/public/orgs/center/logo')
    expect(ident?.signature_name).toBe('أحمد')
    const hosted = identityFromOrg({
      ...org,
      logo_url: 'https://example.com/durable.png',
    } as Organization)
    expect(hosted?.logo_url).toBe('https://example.com/durable.png')
    expect(identityFromOrg(null)).toBeNull()
  })

  it('parent report WhatsApp text carries the org name', () => {
    const params = {
      studentName: 'أحمد محمد',
      attendancePct: 90,
      averagePct: 80,
      balanceText: '0 ج.م',
    }
    const branded = buildParentReportText(
      { ...params, orgName: 'سنتر النور' },
      T_AR,
    )
    expect(branded).toContain('سنتر النور')
    expect(branded).toContain('أحمد محمد')
    // No org given: neutral fallback, never a blank and never the
    // platform brand in another teacher's message (Dec 14).
    expect(buildParentReportText(params, T_AR)).toContain('المنصة التعليمية')
    expect(buildParentReportText(params, T_AR)).not.toContain('Be Brand')
  })
})

// --- login page -------------------------------------------------------------

describe('login page identity', () => {
  it('renders the neutral platform login with no org in the link', async () => {
    installFetch()
    window.history.pushState({}, '', '/login')
    render(<App />)
    expect(
      await screen.findByText('أهلًا بيك! سجّل دخولك عشان تتابع دروسك ودرجاتك'),
    ).toBeInTheDocument()
    expect(screen.getByText('يعمل بواسطة Be Brand')).toBeInTheDocument()
  })

  it('renders the cinematic Be Brand login for the brand org only', async () => {
    installFetch()
    window.history.pushState({}, '', '/login?org=be-brand')
    render(<App />)
    // The cinema wordmark — the teacher photo + BE BRAND stage.
    expect(await screen.findByText('BE BRAND')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('01012345678')).toBeInTheDocument()
  })

  it('renders another org’s own branded login (logo, name, colors)', async () => {
    installFetch()
    window.history.pushState({}, '', '/login?org=center')
    render(<App />)
    expect(await screen.findByText('سنتر النور')).toBeInTheDocument()
    expect(screen.getByText('أهلًا بيك في سنتر النور')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('01012345678')).toBeInTheDocument()
  })

  it('renders the pull-lamp login: dark until the cord is pulled', async () => {
    installFetch()
    window.history.pushState({}, '', '/login?org=lamp-center')
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText('شدّ اللمبة وادخل')).toBeInTheDocument()
    // The form is hidden until the light is on.
    expect(
      screen.queryByPlaceholderText('01012345678'),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'شد الحبل' }))
    expect(await screen.findByText('النور ولّع — أهلًا بيك')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('01012345678')).toBeInTheDocument()
  })

  it('resolves /o/:slug/login to that org’s login', async () => {
    installFetch()
    window.history.pushState({}, '', '/o/center/login')
    render(<App />)
    expect(await screen.findByText('سنتر النور')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('01012345678')).toBeInTheDocument()
  })

  it('falls back to neutral for an unknown slug', async () => {
    installFetch()
    window.history.pushState({}, '', '/login?org=no-such-org')
    render(<App />)
    expect(
      await screen.findByText('أهلًا بيك! سجّل دخولك عشان تتابع دروسك ودرجاتك'),
    ).toBeInTheDocument()
  })
})

// --- public landing page ----------------------------------------------------

describe('public landing page', () => {
  it('shows links, groups + EGP prices, and a book button under the org name', async () => {
    installFetch()
    window.history.pushState({}, '', '/o/center')
    render(<App />)
    expect(await screen.findByText('سنتر النور')).toBeInTheDocument()
    expect(screen.getByText('أهلًا بيك في سنتر النور')).toBeInTheDocument()
    // Links.
    expect(screen.getByText('فيسبوك')).toBeInTheDocument()
    expect(screen.getByText('شبرا الخيمة')).toBeInTheDocument()
    // Groups + prices (15000 piasters = 150 EGP; null = price on booking).
    expect(screen.getByText('أولى إعدادي — السبت')).toBeInTheDocument()
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'SPAN' && el.textContent?.trim() === '150 ج.م شهريًا',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('اسأل عن السعر عند الحجز')).toBeInTheDocument()
    // Book-your-place: a wa.me link to the org phone, message under
    // the org name (manual only — the teacher's phone opens WhatsApp).
    const book = screen.getByRole('link', { name: /احجز مكانك/ })
    expect(book.getAttribute('href')).toContain('wa.me/201155795190')
    expect(decodeURIComponent(book.getAttribute('href') ?? '')).toContain(
      'سنتر النور',
    )
    expect(screen.getByText('يعمل بواسطة Be Brand')).toBeInTheDocument()
  })

  it('shows a plain not-found state for an unknown or hidden page', async () => {
    installFetch()
    window.history.pushState({}, '', '/o/no-such-org')
    render(<App />)
    expect(
      await screen.findByText('هذه الصفحة غير موجودة أو غير ظاهرة حاليًا.'),
    ).toBeInTheDocument()
  })
})

// --- branded print header + signature ---------------------------------------

describe('branded print header', () => {
  it('shows the org logo, name and colors; falls back neutral', () => {
    const { rerender } = render(
      <OrgBrandHeader
        identity={CENTER_IDENTITY}
        subtitle="كشف درجات"
        fallbackName="المنصة التعليمية"
      />,
    )
    expect(screen.getByText('سنتر النور')).toBeInTheDocument()
    expect(screen.getByText('كشف درجات')).toBeInTheDocument()
    rerender(
      <OrgBrandHeader
        identity={null}
        subtitle="كشف درجات"
        fallbackName="المنصة التعليمية"
      />,
    )
    expect(screen.getByText('المنصة التعليمية')).toBeInTheDocument()
    expect(screen.queryByText('Be Brand')).not.toBeInTheDocument()
  })

  it('shows the teacher signature (name and/or image), or nothing', () => {
    const { rerender } = render(
      <OrgSignature
        identity={identity({ signature_name: 'أحمد محمد' })}
        label="توقيع المدرس"
      />,
    )
    expect(screen.getByText('أحمد محمد')).toBeInTheDocument()
    expect(screen.getByText('توقيع المدرس')).toBeInTheDocument()
    rerender(<OrgSignature identity={identity({})} label="توقيع المدرس" />)
    expect(screen.queryByText('توقيع المدرس')).not.toBeInTheDocument()
  })
})
