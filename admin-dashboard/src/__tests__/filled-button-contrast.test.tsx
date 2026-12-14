import { describe, expect, it } from 'vitest'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'

const css = readFileSync('src/index.css', 'utf8') as string
const ui = readFileSync('src/components/ui.tsx', 'utf8') as string
const profile = readFileSync('src/pages/Profile.tsx', 'utf8') as string

describe('filled button contrast (owner screenshot Dec 13)', () => {
  it('student scope is warm light, so dark: never applies inside it', () => {
    expect(css).toContain('@custom-variant dark (&:where(.dark, .dark *));')
    expect(css).not.toContain('.student-cinema *));')
  })
  it('on-* tokens: white on filled colors in light/student, dark only in true dark', () => {
    expect(css).toContain('--on-accent: #ffffff; --on-whatsapp: #ffffff;')
    expect(css).toContain('--on-accent: #1e1b33; --on-whatsapp: #1e1b33;')
  })
  it('primary and WhatsApp buttons use on-tokens, no dark:text override', () => {
    expect(ui).toContain('bg-accent text-on-accent')
    expect(profile).toContain('bg-whatsapp px-4 py-2 text-sm font-bold text-on-whatsapp')
    expect(ui + profile).not.toContain('dark:text-[#1e1b33]')
  })
})
