// @ts-expect-error no @types/node in this project; fs/path are node-only
import { readFileSync } from 'node:fs'
// @ts-expect-error no @types/node
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

declare const process: { cwd(): string }

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')
const ui = readFileSync(resolve(process.cwd(), 'src/components/ui.tsx'), 'utf8')

describe('soul redesign (charter, no mascot)', () => {
  it('ships the soul layer: hero orbit, glass dock, spring sheet', () => {
    expect(css).toContain('SOUL REDESIGN')
    expect(css).toContain('.bb-page-hero')
    expect(css).toContain('soul-sheet')
    expect(css).toContain('.bb-dock a.bb-nav-active')
    expect(css).toContain('prefers-reduced-motion')
  })
  it('has no mascot shape anywhere in the soul layer', () => {
    const soul = css.slice(css.indexOf('SOUL REDESIGN'))
    expect(soul).not.toContain('bb-depth-mascot')
    expect(soul).not.toContain('bb-depth-peek')
    expect(ui).not.toContain('DepthMascot')
  })
  it('wires shared primitives to the soul hooks', () => {
    expect(ui).toContain('bb-page-hero')
    expect(ui).toContain('bb-stat relative')
    expect(ui).toContain('bb-error')
  })
  it('keeps every role world', () => {
    for (const role of ['owner', 'teacher', 'student', 'parent', 'assistant', 'admin']) {
      expect(css).toContain(`.role-id-${role}`)
    }
  })
})
