// Break-the-system Dec 18 regressions: axe aria-required-children on
// day strip / collection tabs (tablist without tabpanel), organizations
// slug overflow, sub-48px auth text links.
import { describe, it, expect } from 'vitest'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'

const src = (p: string) => readFileSync(`src/${p}`, 'utf8')

describe('break-system Dec 18', () => {
  it('no tablist/tab roles without tabpanel (axe aria-required-children)', () => {
    for (const f of ['components/ui.tsx', 'pages/trust.tsx']) {
      const s = src(f)
      expect(s).not.toContain('role="tablist"')
      expect(s).not.toContain('role="tab"')
      expect(s).toContain('aria-pressed')
    }
  })
  it('organization slug breaks instead of overflowing the hero', () => {
    expect(src('pages/admin.tsx')).toContain('<Bidi className="break-all">/o/')
  })
  it('auth text links have 48px tap height', () => {
    const s = src('pages/public.tsx')
    expect(s.match(/inline-flex items-center min-h-12/g)?.length).toBe(3)
  })
})
