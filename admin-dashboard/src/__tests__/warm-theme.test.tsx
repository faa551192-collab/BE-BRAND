// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Warm-light theme (owner approved Dec 13, «كله فاتح دافي»):
// cream bg, peach hero, deep purple accent, red danger-filled only.
describe('warm-light theme tokens', () => {
  const css = readFileSync('src/index.css', 'utf8')
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')

  it('root + student scope are warm cream with peach hero', () => {
    expect(css).toContain('--background: #f7f1e5;')
    expect(css).toContain('--peach: #f0c18d;')
    expect(css).toContain('--hero-bg: #f0c18d;')
    expect(css).toContain('--hero-text: #1e1b33;')
    expect(css).toContain('--accent: #49426c;')
    expect(css).toContain('--radius-card: 2rem;')
  })

  it('no near-black cinema surface remains; red is danger token only', () => {
    expect(bare).not.toContain('#0a0a0c')
    expect(bare).not.toContain('#141416')
    expect(css).toContain('--danger: #c81e1e;')
  })

  it('warm components exist: pastel progress, avatar stack, ticket, logo disc', () => {
    for (const cls of ['.bb-progress', '.bb-avatars', '.bb-ticket', '.bb-logo-disc']) {
      expect(css).toContain(cls)
    }
  })
})
