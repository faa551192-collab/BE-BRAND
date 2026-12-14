// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../lib/whiteLabel'

const css = readFileSync('src/index.css', 'utf8')
const ui = readFileSync('src/components/ui.tsx', 'utf8')
const main = readFileSync('src/main.tsx', 'utf8')

describe('purple/peach identity (owner Dec 14)', () => {
  it('white bg, deep purple hero, peach ticket tokens', () => {
    expect(css).toContain('--background: #ffffff;')
    expect(css).toContain('--accent: #2b124c;')
    expect(css).toContain('--hero-bg: #2b124c;')
    expect(css).toContain('--peach: #dfb6b2;')
    expect(css).toContain('--peach-soft: #fbe4d8;')
    expect(css).toContain('--text: #190019;')
  })
  it('black dock frame and dashed peach ticket', () => {
    expect(css).toContain('.bb-dock {\n  background: #190019;')
    expect(css).toContain('border: 2px dashed')
    expect(css).toContain('background: #2b124c;\n  color: #ffffff;')
  })
  it('staff PageHeader is purple hero and SW force-refreshes stale cream shell', () => {
    expect(ui).toContain('bb-hero mb-8 flex')
    expect(main).toContain('onNeedRefresh')
    expect(main).toContain('updateSW(true)')
    expect(main).toContain('registration.update()')
  })
  it('contrast AA for main pairs', () => {
    expect(contrastRatio('#190019', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#2b124c')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#190019', '#dfb6b2')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#fbe4d8', '#2b124c')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#522b5b', '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})
