/**
 * Public/platform slice audit (Dec 13): white-label leak on the
 * invite page, org-color contrast (filled buttons + heading/price
 * text), unsafe public links, dark-mode danger text, and the
 * 360px table contract on Platform/Organizations.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from '../App'
import {
  contrastRatio,
  ensureContrast,
  orgColors,
  readableTextOn,
  safeExternalHref,
} from '../lib/whiteLabel'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'

const css = readFileSync('src/index.css', 'utf8') as string
const platform = readFileSync('src/pages/Platform.tsx', 'utf8') as string
const organizations = readFileSync(
  'src/pages/Organizations.tsx',
  'utf8',
) as string
const login = readFileSync('src/pages/Login.tsx', 'utf8') as string

describe('org color contrast helpers', () => {
  it('readableTextOn clears AA on light and dark primaries', () => {
    // Peach/gold primaries: white text was ~1.6:1 (invisible).
    expect(readableTextOn('#f0c18d')).toBe('#14101f')
    expect(readableTextOn('#c9a227')).toBe('#14101f')
    expect(readableTextOn('#49426c')).toBe('#ffffff')
    for (const bg of ['#e8112d', '#1b5e3b', '#0c4a6e', '#c2410c', '#f0c18d']) {
      expect(contrastRatio(readableTextOn(bg), bg)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('ensureContrast leaves passing colors and fixes failing ones', () => {
    expect(ensureContrast('#49426c', '#f0c18d')).toBe('#49426c')
    // Sunset orange on the peach hero was 3.14:1.
    const fixed = ensureContrast('#c2410c', '#f0c18d')
    expect(contrastRatio(fixed, '#f0c18d')).toBeGreaterThanOrEqual(4.5)
    // Fallback purple on the dark surface was 1:1.
    const onDark = ensureContrast('#49426c', '#49426c')
    expect(contrastRatio(onDark, '#49426c')).toBeGreaterThanOrEqual(4.5)
  })

  it('orgColors rejects invalid owner-typed colors', () => {
    expect(
      orgColors({ primary_color: 'red;evil', accent_color: '#abc' } as never),
    ).toEqual({ primary: '#2b124c', accent: '#aabbcc' })
  })

  it('safeExternalHref blocks javascript: and schemeless links', () => {
    expect(safeExternalHref('javascript:alert(1)')).toBeNull()
    expect(safeExternalHref('wa.me/201000000000')).toBeNull()
    expect(safeExternalHref('https://wa.me/201000000000')).toContain('wa.me')
    expect(safeExternalHref(null)).toBeNull()
  })
})

describe('shared contrast tokens', () => {
  it('danger-as-text has a dark value that clears AA on surface', () => {
    expect(css).toContain('--danger-text: #c81e1e;')
    expect(css).toContain('--danger-text: #fda4af;')
    expect(css).toContain('--color-danger-text: var(--danger-text);')
    expect(contrastRatio('#fda4af', '#49426c')).toBeGreaterThanOrEqual(4.5)
  })

  it('hero accent text cannot vanish peach-on-peach in dark mode', () => {
    expect(css).toContain('.bb-hero .text-accent { color: #fbe4d8; }')
  })

  it('page never scrolls sideways from decorative absolutes', () => {
    expect(css).toContain('overflow-x: clip;')
  })
})

describe('360px table contract', () => {
  it('platform multi-column tables scroll with readable columns', () => {
    expect(platform).toContain('min-w-[760px]') // plans
    expect(platform.match(/min-w-\[640px\]/g)?.length).toBeGreaterThanOrEqual(4)
    expect(platform).not.toContain('<table className="w-full text-sm">\n              <thead>\n                <tr className="border-b border-border text-start text-muted">\n                  <th scope="col" className="py-2 text-start font-medium">{t.planName}</th>')
  })

  it('organizations members table keeps name/email readable', () => {
    expect(organizations).toContain('min-w-[640px]')
  })

  it('login has no duplicate JSX attributes left from the phone edit', () => {
    expect(login).not.toContain('placeholder="name@example.com"')
    expect(login.match(/placeholder="01012345678"/g)?.length).toBe(2)
    expect(login).not.toContain('text-white')
  })
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('invite page white label', () => {
  it("shows the inviting org, not the BE BRAND wordmark", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/invites/')) {
          return jsonResponse({
            organization_name: 'مركز النور',
            group_name: 'مجموعة أ',
            grade_level: 'prep2',
            student_name: null,
            expires_at: null,
            consent: { version: 'v1', text_ar: 'موافقة', text_en: 'Consent' },
          })
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(
            { error: { code: 'unauthorized', message: 'Authentication required.' } },
            401,
          )
        }
        return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
      }),
    )
    window.history.pushState({}, '', '/invite/test-token')
    render(<App />)
    // Org name in the hero AND the group line; no brand wordmark.
    expect((await screen.findAllByText(/مركز النور/)).length).toBeGreaterThan(0)
    expect(screen.queryByText('BE BRAND')).not.toBeInTheDocument()
    expect(screen.getByText('يعمل بواسطة Be Brand')).toBeInTheDocument()
  })
})
