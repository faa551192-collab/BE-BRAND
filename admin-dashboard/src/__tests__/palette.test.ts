import { describe, it, expect } from 'vitest'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
import { CONTRAST_PAIRS, PALETTES, SEMANTIC, worldForRole, glassSearchAllowed } from '../design/tokens'

// Batch F Wave 1 DNA guard (replaces the blue/white guard with equal
// or greater strength): OKLCH tokens are the single colour source,
// 4 worlds x 6-step mono palettes, semantic colours separate, AA
// contrast on every pair actually used, no raw hex outside the
// tokens files — with ONE scoped exception: src/motion/** legacy
// presets (819 hex occurrences in 412 files at Wave 1 start) are
// Wave 2's motion-token job; churning 412 files in Wave 1 would
// break surgical-change discipline. The exception is counted and
// capped here so it can only shrink.
const files = Object.fromEntries(Object.entries(
  import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
).filter(([path]) => !path.endsWith('api-types.generated.ts')))
const css = readFileSync('src/index.css', 'utf8') as string
const tokensCss = readFileSync('src/design/tokens.css', 'utf8') as string
const fontsCss = readFileSync('src/design/fonts.css', 'utf8') as string
const html = readFileSync('index.html', 'utf8') as string

const hexHits = (content: string) => [
  ...content.matchAll(/(?:^|[\s'":(,=[])#([0-9a-fA-F]{6})\b/gm),
  ...content.matchAll(/['":=]#([0-9a-fA-F]{3})\b/g),
]

describe('visual DNA tokens guard', () => {
  it('no raw hex outside design tokens (motion migrated, cap 0)', () => {
    let motionHex = 0
    for (const [f, content] of Object.entries(files)) {
      if (f.includes('palette.test') || f.includes('/design/')) continue
      // Test fixtures (e.g. identity colour-picker values, legacy
      // motion accent assertion) are data, not app colours.
      if (f.includes('.test.')) continue
      const hits = hexHits(content)
      if (f.includes('/motion/')) { motionHex += hits.length; continue }
      expect(hits.map(h => h[0]), `${f} has raw hex outside tokens`).toEqual([])
    }
    expect(hexHits(css).length, 'index.css raw hex').toBe(0)
    // Wave 2a W2.1: migration complete (819->567->315->63->0).
    expect(motionHex).toBe(0)
  })
  it('tokens.css carries 4 worlds x 6 OKLCH steps + semantic + dark parity', () => {
    for (const world of ['parent', 'student', 'staff', 'super'] as const) {
      expect(PALETTES[world]).toHaveLength(6)
      for (let i = 1; i <= 6; i++) {
        expect(tokensCss).toContain(`--bb-${world}-${i}: oklch(`)
        expect(tokensCss).toContain(PALETTES[world][i - 1])
      }
      expect(tokensCss).toContain(`[data-world="${world}"]`)
    }
    for (const [name, hex] of Object.entries(SEMANTIC)) {
      expect(tokensCss).toContain(`--bb-${name}: oklch(`)
      expect(tokensCss).toContain(hex)
    }
    expect(tokensCss).toContain('html[data-theme="dark"]')
    expect(tokensCss).toContain('--w-hero-grad')
    expect(tokensCss).toContain('--bb-badge: 44px')
  })
  it('every used text/background pair meets AA >= 4.5 (recomputed)', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const [fg, bg, use, documented] of CONTRAST_PAIRS) {
      const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05)
      expect(ratio, `${use}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      expect(Math.abs(ratio - documented), `${use} documented ratio`).toBeLessThan(0.06)
    }
  })
  it('C4: icon-on-tile + focus pairs pass; old SUPER dark-on-dark fails', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const iconPairs = CONTRAST_PAIRS.filter(([, , use]) => use.includes('icon on tile'))
    const focusPairs = CONTRAST_PAIRS.filter(([, , use]) => use.includes('focus on bg'))
    expect(iconPairs).toHaveLength(4) // one per palette/world
    expect(focusPairs).toHaveLength(4)
    for (const [fg, bg, use] of iconPairs)
      expect(ratio(fg, bg), use).toBeGreaterThanOrEqual(4.5)
    for (const [fg, bg, use] of focusPairs)
      expect(ratio(fg, bg), use).toBeGreaterThanOrEqual(3) // UI components
    // Regression proof: the pre-closure SUPER tile icon
    // (#123B6D on #0A2547 tint) was dark-on-dark and MUST fail 3:1.
    expect(ratio('#123B6D', '#0A2547')).toBeLessThan(3)
    // Tokens actually wired: icon/focus vars per world + CSS use.
    for (const v of ['--w-icon:', '--w-icon-bg:', '--w-focus:'])
      expect(tokensCss.split(v).length - 1, v).toBeGreaterThanOrEqual(4)
    expect(css).toContain('var(--w-icon')
    expect(css).toContain('var(--w-focus')
  })
  it('role map: 7 roles -> 4 worlds, glass search scope', () => {
    expect(worldForRole('PARENT', false)).toBe('parent')
    expect(worldForRole('STUDENT', false)).toBe('student')
    for (const r of ['ORGANIZATION_OWNER', 'ADMIN', 'ASSISTANT', 'TEACHER'])
      expect(worldForRole(r, false)).toBe('staff')
    expect(worldForRole(null, true)).toBe('super')
    expect(glassSearchAllowed('TEACHER', false)).toBe(true)
    expect(glassSearchAllowed('ORGANIZATION_OWNER', false)).toBe(true)
    expect(glassSearchAllowed(null, true)).toBe(true)
    for (const r of ['PARENT', 'STUDENT', 'ADMIN', 'ASSISTANT'])
      expect(glassSearchAllowed(r, false)).toBe(false)
  })
  it('DNA pieces present: card-on-card, hero, dock, glass, semantic, typography', () => {
    for (const token of ['.hero-card', '.card-dna', '.row-dna', '.icon-badge',
      '.glass-search', '.status-success', '.status-warning', '.status-error',
      '.dock', '.dock-on', '.chip-on', '.kpi-hero', 'tabular-nums',
      'line-height: 1.6', 'letter-spacing: 0', 'font-weight: 700',
      'prefers-reduced-motion', 'aria-checked="true"'])
      expect(css, token).toContain(token)
    expect(fontsCss).toContain("font-family: 'Alexandria'")
    expect(fontsCss).toContain("font-family: 'Outfit'")
    expect(fontsCss).toContain('font-weight: 400 700')
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).toContain('visual-dna-wave1')
  })
  it('lucide only: no other icon library anywhere', () => {
    const bad = /from\s+['"](react-icons|@mui\/icons|@fortawesome|@heroicons|@iconify)/
    for (const [f, content] of Object.entries(files))
      expect(content, f).not.toMatch(bad)
  })
  it('no ticket or 3d leftovers', () => {
    const bad = /ticket|تيكت|hero3d|tile3d|row3d|dock3d|depth-bg|btn-accent|text-accent|bg-accent/i
    for (const [f, content] of Object.entries(files))
      if (!f.includes('palette.test')) expect(content, f).not.toMatch(bad)
  })
})
