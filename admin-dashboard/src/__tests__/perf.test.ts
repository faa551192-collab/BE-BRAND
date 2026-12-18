import { describe, it, expect } from 'vitest'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
const files = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const css = readFileSync('src/index.css', 'utf8') as string
const app = readFileSync('src/App.tsx', 'utf8') as string
// Smoothness guard: compositor-only motion, lazy routes, no CLS
// skeletons, reduced motion respected everywhere.
describe('smoothness guard', () => {
  it('CSS transitions animate transform/opacity only', () => {
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
      for (const part of m[1].split(','))
        expect(part.trim(), m[1]).toMatch(/^(transform|opacity)\b/)
    }
    expect(css).not.toMatch(/transition:\s*all/)
    for (const m of css.matchAll(/@keyframes\s+[\w-]+\s*\{([^}]*)\}/g))
      expect(m[1]).not.toMatch(/\b(width|height|top|left|margin|padding|background-position)\s*:/)
  })
  it('motion animate/initial props never touch layout', () => {
    const layout = /\b(width|height|top|left|right|bottom|margin\w*|padding\w*|fontSize)\s*:/
    for (const [f, content] of Object.entries(files)) {
      if (f.includes('perf.test')) continue
      for (const m of content.matchAll(/(?:animate|initial|whileTap|whileHover|exit)=\{([^}]*)\}/g))
        expect(m[1], `${f}: ${m[0]}`).not.toMatch(layout)
    }
  })
  it('routes are lazy and motion is LazyMotion/domAnimation', () => {
    expect(app).toContain('LazyMotion')
    expect(app).toContain('motion-features')
    expect((app.match(/lazy\(\(\) => import/g) ?? []).length).toBeGreaterThanOrEqual(20)
    expect(app).toContain('PageSkeleton')
  })
  it('no full motion import anywhere (m only)', () => {
    for (const [f, content] of Object.entries(files)) {
      if (f.includes('perf.test')) continue
      expect(content, f).not.toMatch(/import \{ motion[,}]/)
    }
  })
  it('reduced motion: CSS kill-switch + hook in motion components', () => {
    expect(css).toContain('prefers-reduced-motion')
    for (const f of ['../components/motion.tsx', '../components/ui.tsx',
                     '../components/shell.tsx', '../components/champion.tsx'])
      expect(files[f], f).toContain('useReducedMotion')
  })
})
