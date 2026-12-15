// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DepthAmbient, DepthMascot } from '../components/DepthMascot'
import { EmptyState, PageHeader } from '../components/ui'
import { LanguageProvider } from '../lib/i18n'

const css = readFileSync('src/index.css', 'utf8') as string
const layout = readFileSync('src/components/Layout.tsx', 'utf8') as string

describe('3D soul everywhere (charter §3, owner Dec 15)', () => {
  it('every role has its own mascot variant + depth palette', () => {
    for (const role of ['owner', 'teacher', 'student', 'parent', 'assistant', 'admin', 'platform'] as const) {
      const { container, unmount } = render(<DepthMascot variant={role} />)
      expect(container.querySelector(`[data-depth-variant="${role}"]`)).not.toBeNull()
      expect(css).toContain(`.role-id-${role} { --depth-a:`)
      unmount()
    }
  })

  it('mascot + ambient are decorative and never take touches', () => {
    const { container } = render(<><DepthAmbient /><DepthMascot /></>)
    expect(container.querySelector('.bb-depth-ambient')?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.bb-depth-mascot')?.getAttribute('aria-hidden')).toBe('true')
    expect(css).toContain('.bb-depth-ambient { position:fixed; inset:0; z-index:0; overflow:hidden; pointer-events:none; }')
    expect(css).toContain('.bb-depth-mascot { display:inline-block; pointer-events:none;')
  })

  it('shell mounts ambient + role mascot on every screen', () => {
    expect(layout).toContain('<DepthAmbient />')
    expect(layout).toContain('<DepthMascot variant={identity.key}')
    expect(layout).toContain('bb-depth-peek')
  })

  it('page headers and empty states carry the depth companion', () => {
    const { container } = render(
      <LanguageProvider>
        <PageHeader title="الطلاب" />
        <EmptyState message="لا يوجد" />
      </LanguageProvider>,
    )
    expect(container.querySelectorAll('.bb-depth-mascot').length).toBe(2)
  })

  it('cheap motion only + reduced-motion freezes it', () => {
    expect(css).toContain('@keyframes bb-depth-float')
    expect(css).toContain('@keyframes bb-depth-bob')
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\s*\.bb-depth-orb,\.bb-depth-body,\.bb-depth-shadow\{ animation:none !important; \}/)
    // No heavy 3D library sneaks in through this layer.
    const pkg = readFileSync('package.json', 'utf8') as string
    expect(pkg).not.toMatch(/three|@react-three|babylon|spline/i)
  })
})
