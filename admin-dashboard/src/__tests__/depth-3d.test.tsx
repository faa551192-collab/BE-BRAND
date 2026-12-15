// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DepthAmbient } from '../components/DepthAmbient'
import { EmptyState, PageHeader } from '../components/ui'
import { LanguageProvider } from '../lib/i18n'

const css = readFileSync('src/index.css', 'utf8') as string
const layout = readFileSync('src/components/Layout.tsx', 'utf8') as string
const ui = readFileSync('src/components/ui.tsx', 'utf8') as string

describe('3D soul everywhere, no mascot shape (owner Dec 15)', () => {
  it('every role keeps its own depth palette (identity stays)', () => {
    for (const role of ['owner', 'teacher', 'student', 'parent', 'assistant', 'admin', 'platform']) {
      expect(css).toContain(`.role-id-${role} { --depth-a:`)
    }
  })

  it('ambient layer is decorative and never takes touches', () => {
    const { container } = render(<DepthAmbient />)
    expect(container.querySelector('.bb-depth-ambient')?.getAttribute('aria-hidden')).toBe('true')
    expect(css).toContain('.bb-depth-ambient { position:fixed; inset:0; z-index:0; overflow:hidden; pointer-events:none; }')
  })

  it('shell mounts ambient depth only — no mascot peek on any screen', () => {
    expect(layout).toContain('<DepthAmbient />')
    expect(layout).not.toContain('DepthMascot')
    expect(layout).not.toContain('bb-depth-peek')
    expect(ui).not.toContain('DepthMascot')
    expect(css).not.toContain('.bb-depth-mascot')
    expect(css).not.toContain('.bb-depth-peek')
  })

  it('page headers and empty states carry no mascot shape', () => {
    const { container } = render(
      <LanguageProvider>
        <PageHeader title="الطلاب" />
        <EmptyState message="لا يوجد" />
      </LanguageProvider>,
    )
    expect(container.querySelectorAll('.bb-depth-mascot').length).toBe(0)
    expect(container.textContent).toContain('الطلاب')
    expect(container.textContent).toContain('لا يوجد')
  })

  it('cheap motion only + reduced-motion freezes it', () => {
    expect(css).toContain('@keyframes bb-depth-float')
    expect(css).not.toContain('@keyframes bb-depth-bob')
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\s*\.bb-depth-orb\{ animation:none !important; \}/)
    // No heavy 3D library sneaks in through this layer.
    const pkg = readFileSync('package.json', 'utf8') as string
    expect(pkg).not.toMatch(/three|@react-three|babylon|spline/i)
  })
})
