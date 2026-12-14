// @ts-expect-error no @types/node in this project; fs is node-only
import { existsSync, readFileSync, readdirSync } from 'node:fs'
// @ts-expect-error no @types/node in this project; path is node-only
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ACCENT_HEX,
  BACKGROUND_HEX,
  PEACH_HEX,
  SURFACE_HEX,
} from '../lib/tokenColors'

/**
 * Color guard (designer-review finding 2, Dec 14): raw colors creep
 * back one re-typed hex at a time, and each one is a future theme
 * break. This test scans every source file under src/ and fails on
 *   - raw hex colors            (#49426c, text-[#fff], …)
 *   - raw rgb()/hsl() literals  (rgba(240,193,141,.8), …)
 *   - raw Tailwind palette classes (bg-slate-900/40, text-amber-900…)
 * outside the allowlist below. Use token utilities (bg-surface,
 * text-warning, bg-scrim…) or var(--token) instead; genuinely new
 * colors get a named token in src/index.css first.
 *
 * Functional neutrals (bg-white / text-black / bg-black on QR print
 * cards, the video stage and watermarks) are not theme colors and
 * are intentionally not matched: only numbered palette shades are.
 *
 * Allowlist — keep minimal, every entry needs its reason:
 */
const ALLOWLIST: Record<string, string> = {
  // The token definitions themselves; the single source of truth.
  'src/index.css': 'design token definitions',
  // White-label presets + contrast math: owner-chosen org colors are
  // data, not theme tokens, and the math needs literal hex.
  'src/lib/whiteLabel.ts': 'white-label presets + contrast math',
  // JS mirror of token hexes for ensureContrast/readableTextOn,
  // which take hex arguments; drift-checked against index.css below.
  'src/lib/tokenColors.ts': 'token hex mirror for contrast APIs',
  // Champion entrance SVG art: gold trophy (#E9B44C/#C98F2D/#FFF3D6)
  // and figure fills are illustration on the dark-purple stage
  // (.bb-champion), never text and never on cream.
  'src/components/ChampionEntrance.tsx': 'champion SVG illustration',
}

const HEX = /#[0-9a-fA-F]{3,8}\b/
const RGB_HSL = /\b(?:rgba?|hsla?)\(\s*\d/
const PALETTE =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|accent|decoration|outline|divide|placeholder|caret|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') out.push(...sourceFiles(full))
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

describe('color guard: no raw colors outside the allowlist', () => {
  it('allowlist entries all exist (no stale exemptions)', () => {
    for (const file of Object.keys(ALLOWLIST)) {
      expect(existsSync(file), `${file} (${ALLOWLIST[file]})`).toBe(true)
    }
  })

  it('src has no raw hex / rgb / Tailwind palette outside allowlist', () => {
    const violations: string[] = []
    for (const full of sourceFiles('src')) {
      const rel = relative('.', full).split('\\').join('/')
      if (rel in ALLOWLIST) continue
      const lines = readFileSync(full, 'utf8').split('\n')
      lines.forEach((line: string, i: number) => {
        if (HEX.test(line) || RGB_HSL.test(line) || PALETTE.test(line)) {
          violations.push(`${rel}:${i + 1}: ${line.trim()}`)
        }
      })
    }
    expect(
      violations,
      'Raw color found. Use a token utility / var(--token), add a ' +
        'named token in src/index.css, or allowlist with a reason:\n' +
        violations.join('\n'),
    ).toEqual([])
  })

  it('tokenColors.ts mirror matches index.css token values', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain(`--accent: ${ACCENT_HEX};`)
    expect(css).toContain(`--peach: ${PEACH_HEX};`)
    expect(css).toContain(`--surface: ${SURFACE_HEX.light};`)
    expect(css).toContain(`--surface: ${SURFACE_HEX.dark};`)
    expect(css).toContain(`--background: ${BACKGROUND_HEX.light};`)
    expect(css).toContain(`--background: ${BACKGROUND_HEX.dark};`)
  })
})
