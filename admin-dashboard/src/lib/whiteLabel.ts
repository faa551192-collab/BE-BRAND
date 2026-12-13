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

/** One-click ready themes: id -> colors. 'heritage' is the
 * green/gold theme that was reserved for white label. */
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
    primary: identity?.primary_color ?? '#49426c',
    accent: identity?.accent_color ?? '#f0c18d',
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
