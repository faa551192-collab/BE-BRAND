import { describe, it, expect } from 'vitest'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
const files = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const css = readFileSync('src/index.css', 'utf8') as string
const html = readFileSync('index.html', 'utf8') as string
const vite = readFileSync('vite.config.ts', 'utf8') as string
const sources: [string, string][] = [
  ...Object.entries(files).filter(([f]) => !f.includes('palette.test')),
  ['src/index.css', css], ['index.html', html], ['vite.config.ts', vite],
]
// Blue/white guard: royal blue / light-blue tints / white / neutrals
// only. A colour passes when it is (near-)neutral, or blue-dominant
// with hue in 195–245°. That admits #1d6ff2 + #eaf2fe + navy/muted
// blue-greys, and rejects purple/violet (hue > 245) and every warm
// hue (orange/peach/amber/red/yellow/pink, hue < 195 or r-dominant).
function isBlueOrNeutral(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d <= 14) return true // white / neutral grey / near-neutral tint
  if (b !== max || b <= r) return false // blue must dominate
  const hue = 60 * (4 + (r - g) / d) // b is max branch
  return hue >= 195 && hue <= 245
}
describe('blue/white identity guard', () => {
  it('every hex colour is blue, white or neutral', () => {
    for (const [f, content] of sources) {
      // 6-digit hex anywhere it can be a colour; 3-digit only quoted/
      // assigned (so prose like "CI run #315" is not a colour).
      const hits = [
        ...content.matchAll(/(?:^|[\s'":(,=\[])#([0-9a-fA-F]{6})\b/gm),
        ...content.matchAll(/['":=]#([0-9a-fA-F]{3})\b/g),
      ]
      for (const m of hits) {
        let h = m[1].toLowerCase()
        if (h.length === 3) h = h.split('').map(c => c + c).join('')
        const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
        expect(isBlueOrNeutral(r, g, b), `${f}: #${h} is not blue/white/neutral`).toBe(true)
      }
    }
  })
  it('every rgb()/rgba() colour is blue, white or neutral', () => {
    for (const [f, content] of sources) {
      for (const m of content.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
        const [r, g, b] = [m[1], m[2], m[3]].map(Number)
        expect(isBlueOrNeutral(r, g, b), `${f}: rgb(${m[1]},${m[2]},${m[3]})`).toBe(true)
      }
    }
  })
  it('no purple/warm hue names or off-token hue utility classes', () => {
    const bad = /\b(purple|violet|lavender|peach|orange|amber|yellow|cyan|teal|pink|magenta|indigo|emerald|turquoise|fuchsia|rose|lime)\b|-(red|green|blue|sky|cyan|teal|amber|orange|purple|violet|pink|yellow|emerald|indigo|rose|lime|fuchsia)-\d/i
    for (const [f, content] of sources) expect(content, f).not.toMatch(bad)
  })
  it('no ticket or 3d leftovers', () => {
    const bad = /ticket|تيكت|hero3d|tile3d|row3d|dock3d|depth-bg|btn-accent|text-accent|bg-accent/i
    for (const [f, content] of sources) expect(content, f).not.toMatch(bad)
  })
  it('royal tokens and signature pieces present', () => {
    for (const token of ['#1d6ff2', '#eaf2fe', '#ffffff', '.hero-card', '.soft-card',
      '.search-capsule', '.filter-circle', '.status-light', '.day-on',
      '.timeline-dot', '.dock', '.dock-plus', '.dock-on', '.chip-on',
      'linear-gradient', 'border-radius: 32px', 'border-radius: 28px',
      'aria-checked="true"'])
      expect(css, token).toContain(token)
    expect(css).toContain('prefers-reduced-motion')
    expect(html).toContain('#1d6ff2')
  })
})
