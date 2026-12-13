/**
 * Visual layer, remaining pages (Dec 13): every staff/parent page
 * carries a page-level hero treatment built from the existing
 * tokens (Card variant="hero" / .bb-hero), not just inherited
 * primitives. Finance hero amounts stay owner-only (supervision
 * sees status counts, never money — owner privacy rule Dec 12).
 */
import { describe, expect, it } from 'vitest'

const raw = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const sources = new Map(
  Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text]),
)

const HERO_PAGES = [
  'Finance.tsx',
  'Students.tsx',
  'Groups.tsx',
  'ParentHome.tsx',
  'Attendance.tsx',
  'Exams.tsx',
  'Homework.tsx',
  'Reports.tsx',
  'Organizations.tsx',
]

describe('page-level hero treatment', () => {
  it.each(HERO_PAGES)('%s uses the hero token', (file) => {
    const src = sources.get(file) ?? ''
    expect(src.includes('variant="hero"') || src.includes('bb-hero'), file).toBe(true)
  })

  it('finance hero money is owner-gated, counts are not amounts', () => {
    const src = sources.get('Finance.tsx') ?? ''
    const hero = src.slice(src.indexOf('variant="hero"'), src.indexOf('variant="hero"') + 2000)
    expect(hero).toContain('isOwner')
  })

  it('parent hero drops the extra blur blob (blur budget)', () => {
    const src = sources.get('ParentHome.tsx') ?? ''
    expect(src).not.toContain('cinema-glow')
  })
})
