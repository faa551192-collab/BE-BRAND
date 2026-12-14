/**
 * White label (Phase 22B, roadmap step 3) — per-org identity.
 *
 * One-click ready themes (heritage green/gold is one of them),
 * login-theme resolution (cinematic only for Be Brand's own org,
 * branded or pull-lamp for everyone else, neutral with no org),
 * public-org fetching (no auth — the login and landing pages read
 * the org from the link BEFORE rendering), and the authenticated
 * org identity the printable dialogs brand themselves with.
 *
 * Typography is unchanged: Alexandria Arabic + Outfit English
 * (owner decision Dec 10). Money stays integer piasters in the
 * API; the landing page formats EGP at the boundary (formatEgp).
 */
import { useQuery } from '@tanstack/react-query'
import { API_URL, api } from './api'
import type { Organization } from './types'

/** The API origin (API_URL without the trailing /api/v1) — a
 * relative logo_url (the uploaded logo) resolves against it. */
export function apiOrigin(): string {
  return API_URL.replace(/\/api\/v1\/?$/, '')
}

export interface PublicIdentity {
  id: string
  name: string
  slug: string
  logo_url: string | null
  primary_color: string | null
  accent_color: string | null
  welcome_line: string | null
  theme_preset: string | null
  login_theme: string
  is_brand_org: boolean
  landing_public: boolean
  public_links: Record<string, string>
  phone: string | null
  address: string | null
  /** Teacher signature — only populated from the authenticated org
   * read (identityFromOrg); the public endpoints never send it. */
  signature_url?: string | null
  signature_name?: string | null
}

export interface PublicOrgGroup {
  id: string
  name: string
  grade_level: string
  /** Effective per-student price in integer piasters; null when no
   * price resolves. The page formats EGP at the boundary. */
  price_piasters: number | null
}

export interface PublicOrg {
  organization: PublicIdentity
  groups: PublicOrgGroup[]
}

export interface LoginIdentity {
  theme: string
  organization: PublicIdentity
}

/** The four login looks. 'neutral' is the generic platform login
 * (no org in the link); 'cinematic' is Be Brand's own login and
 * never renders for another org. */
export type LoginTheme = 'cinematic' | 'branded' | 'lamp' | 'neutral'

/** Fallback identity colors for an org that never set its own —
 * the warm system's accent purple + peach (mirrors --accent /
 * --peach in index.css). Single source: orgColors, ensureContrast
 * and the identity form's defaults all read from here. */
export const DEFAULT_ORG_COLORS = {
  primary: '#2b124c',
  accent: '#dfb6b2',
} as const

/** One-click ready themes: id -> colors. 'heritage' is the
 * green/gold theme that was reserved for white label. 'be-brand'
 * is the platform's own original red/black identity — the picker
 * labels it as such so a teacher does not pick it by accident. */
export const THEME_PRESETS = {
  'be-brand': { primary: '#e8112d', accent: '#0a0a0c' },
  heritage: { primary: '#1b5e3b', accent: '#c9a227' },
  ocean: { primary: '#0c4a6e', accent: '#38bdf8' },
  sunset: { primary: '#c2410c', accent: '#fbbf24' },
} as const

export type ThemePresetId = keyof typeof THEME_PRESETS

export const THEME_PRESET_IDS: ThemePresetId[] = [
  'be-brand',
  'heritage',
  'ocean',
  'sunset',
]

/** Colors for a preset id, or null for 'custom'/unknown. */
export function presetColors(
  id: string | null | undefined,
): { primary: string; accent: string } | null {
  if (!id || !(id in THEME_PRESETS)) return null
  return THEME_PRESETS[id as ThemePresetId]
}

/** Which login look a visitor sees for this org (null identity =
 * no org in the link -> neutral platform login). Mirrors the
 * backend's effective_login_theme: the brand org gets cinematic
 * unless it explicitly chose the lamp. */
export function resolveLoginTheme(
  identity: PublicIdentity | null | undefined,
): LoginTheme {
  if (!identity) return 'neutral'
  if (identity.is_brand_org && identity.login_theme !== 'lamp') {
    return 'cinematic'
  }
  return identity.login_theme === 'lamp' ? 'lamp' : 'branded'
}

/** The org's colors with the Be Brand fallback (an org that never
 * set colors still gets a real look). */
export function orgColors(identity: PublicIdentity | null | undefined): {
  primary: string
  accent: string
} {
  return {
    primary:
      normalizeHex(identity?.primary_color) ?? DEFAULT_ORG_COLORS.primary,
    accent: normalizeHex(identity?.accent_color) ?? DEFAULT_ORG_COLORS.accent,
  }
}

/** '#rgb' / '#rrggbb' -> '#rrggbb', anything else -> null. An org
 * color is owner-typed data: an invalid value used as a button
 * background would silently drop the fill and strand white text
 * on the page background. */
export function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null
  const v = value.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(v)) return v
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
  }
  return null
}

function luminance(hex: string): number {
  const h = normalizeHex(hex) ?? '#000000'
  const channel = (i: number) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** WCAG contrast ratio between two hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Readable text color ON a filled org color: white or near-black,
 * whichever contrasts more (a peach/gold primary with white text
 * was ~1.6:1 — invisible). The better of the two always clears
 * WCAG AA 4.5:1 for normal text. */
export function readableTextOn(background: string): string {
  return contrastRatio('#ffffff', background) >=
    contrastRatio('#14101f', background)
    ? '#ffffff'
    : '#14101f'
}

/** The org color nudged toward black/white until it reads as TEXT
 * on `background` at `min` contrast (headings, prices, icons).
 * A color already passing is returned unchanged, so a deliberate
 * brand color that works is never altered. */
export function ensureContrast(
  color: string,
  background: string,
  min = 4.5,
): string {
  const base = normalizeHex(color) ?? DEFAULT_ORG_COLORS.primary
  if (contrastRatio(base, background) >= min) return base
  const target = luminance(background) > 0.18 ? 0 : 255
  const rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16))
  for (let step = 1; step <= 20; step++) {
    const mixed = rgb.map((c) => Math.round(c + ((target - c) * step) / 20))
    const hex = `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`
    if (contrastRatio(hex, background) >= min) return hex
  }
  return target === 0 ? '#000000' : '#ffffff'
}

/** Public links are owner-typed: only web/phone/mail targets may
 * render as hrefs — a `javascript:` value must never reach the
 * landing page. Returns null for anything unsafe/unparseable. */
export function safeExternalHref(
  value: string | null | undefined,
): string | null {
  if (!value) return null
  try {
    const url = new URL(value.trim())
    return ['https:', 'http:', 'tel:', 'mailto:'].includes(url.protocol)
      ? url.href
      : null
  } catch {
    return null
  }
}

/** Resolve a logo_url to a loadable src: absolute links as-is, a
 * relative path (the uploaded logo) against the API. The backend
 * returns "/api/v1/public/orgs/<slug>/logo" (the router mount
 * prefix included — omitting it was the Dec 11 live 404 bug);
 * a legacy "/public/..." path from a cached response gets the
 * prefix restored instead of 404ing. */
export function logoSrc(
  logoUrl: string | null | undefined,
): string | null {
  if (!logoUrl) return null
  if (logoUrl.startsWith('http://') || logoUrl.startsWith('https://')) {
    return logoUrl
  }
  if (logoUrl.startsWith('/api/v1/')) return `${apiOrigin()}${logoUrl}`
  return `${API_URL}${logoUrl.startsWith('/') ? '' : '/'}${logoUrl}`
}

/** The org's public landing page URL (route /o/:slug). */
export function landingUrl(slug: string): string {
  return `${window.location.origin}/o/${slug}`
}

/** Public fetch (no auth): the login identity for ?org=<slug>.
 * Unknown slug -> null (the page renders the neutral login). */
export async function fetchLoginIdentity(
  slug: string,
): Promise<LoginIdentity | null> {
  const res = await fetch(
    `${API_URL}/public/orgs/${encodeURIComponent(slug)}/login`,
  )
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Failed to load organization (${res.status})`)
  return (await res.json()) as LoginIdentity
}

/** Public fetch (no auth): the landing page for /o/<slug>. Unknown
 * slug or a page hidden by the super admin -> null. */
export async function fetchPublicOrg(
  slug: string,
): Promise<PublicOrg | null> {
  const res = await fetch(
    `${API_URL}/public/orgs/${encodeURIComponent(slug)}`,
  )
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Failed to load organization (${res.status})`)
  return (await res.json()) as PublicOrg
}

/** The current org's identity (authenticated, cached like the other
 * org reads) — used by the printable dialogs (grade card, receipt,
 * QR card) to brand themselves with the org's logo/colors. */
export function useOrgIdentity(orgId: string | undefined) {
  return useQuery({
    queryKey: ['org-identity', orgId],
    queryFn: () => api<Organization>(`/organizations/${orgId}`),
    enabled: !!orgId,
  })
}

/** Pick the identity fields out of an Organization row. The
 *  effective logo mirrors the backend (app/white_label.py
 *  effective_logo_url): the hosted link wins; otherwise the
 *  uploaded file, served from the public logo endpoint. */
export function identityFromOrg(
  org: Organization | null | undefined,
): PublicIdentity | null {
  if (!org) return null
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    logo_url:
      org.logo_url ??
      (org.logo_upload_path
        ? `/api/v1/public/orgs/${org.slug}/logo`
        : null),
    primary_color: org.primary_color ?? null,
    accent_color: org.accent_color ?? null,
    welcome_line: org.welcome_line ?? null,
    theme_preset: org.theme_preset ?? null,
    login_theme: org.login_theme ?? 'branded',
    is_brand_org: org.is_brand_org ?? false,
    landing_public: org.landing_public ?? true,
    public_links: org.public_links ?? {},
    phone: org.phone ?? null,
    address: org.address ?? null,
    signature_url:
      org.signature_url ??
      (org.signature_upload_path
        ? `/api/v1/public/orgs/${org.slug}/signature`
        : null),
    signature_name: org.signature_name ?? null,
  }
}

/** The current org's identity for authenticated pages — the ONE
 * source every screen reads (hero, watermark, QR, WhatsApp, shell)
 * instead of hardcoded brand strings. Any org member (student and
 * parent included) may read their own org row, so no extra backend
 * surface is needed. Shares the ['org-identity', orgId] cache with
 * the printable dialogs. */
export function useCurrentOrgIdentity(orgId: string | undefined) {
  const query = useOrgIdentity(orgId)
  return { ...query, identity: identityFromOrg(query.data) }
}

/** Be Brand's own org identity, exactly as Mostafa's students have
 * always seen it. These constants may ONLY render when the current
 * org is the brand org (is_brand_org) — anywhere else they are the
 * identity leak the Dec 14 plan fixes. */
export const BRAND_ORG_NAME = 'Be Brand'
export const BRAND_WATERMARK_WORD = 'BE BRAND'
export const BRAND_TEACHER_PHOTO = '/brand/teacher.jpg'

export interface OrgHeroIdentity {
  isBrandOrg: boolean
  /** Org name to show; null while identity is unknown (render the
   * caller's neutral fallback, never the platform brand). */
  displayName: string | null
  /** Giant background word; null when unknown (render nothing
   * rather than flash the wrong brand). */
  watermarkWord: string | null
  /** Teacher photo (brand org) or org logo; null = initial disc. */
  photoSrc: string | null
  /** First letter of the org name for the neutral disc. */
  initial: string
}

/** Resolve what a student/parent hero shows for this org. The brand
 * org keeps its cinematic identity byte-for-byte; every other org
 * shows its own name/logo, or a neutral initial when it never
 * uploaded one; unknown identity stays neutral. */
export function orgHeroIdentity(
  identity: PublicIdentity | null | undefined,
): OrgHeroIdentity {
  if (identity?.is_brand_org) {
    return {
      isBrandOrg: true,
      displayName: BRAND_ORG_NAME,
      watermarkWord: BRAND_WATERMARK_WORD,
      photoSrc: BRAND_TEACHER_PHOTO,
      initial: 'B',
    }
  }
  if (!identity) {
    return {
      isBrandOrg: false,
      displayName: null,
      watermarkWord: null,
      photoSrc: null,
      initial: '',
    }
  }
  return {
    isBrandOrg: false,
    displayName: identity.name,
    watermarkWord: identity.name.toUpperCase(),
    photoSrc: logoSrc(identity.logo_url),
    initial: identity.name.trim().charAt(0),
  }
}

/** The org name for sentences/messages ({org} slots, WhatsApp):
 * the brand org's name, another org's own name, or the caller's
 * neutral fallback while identity is unknown — never a hardcoded
 * platform brand in another teacher's message. */
export function orgNameOrNeutral(
  identity: PublicIdentity | null | undefined,
  neutralFallback: string,
): string {
  if (identity?.is_brand_org) return BRAND_ORG_NAME
  return identity?.name ?? neutralFallback
}
