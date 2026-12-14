// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { roleIdentity } from '../lib/roleIdentity'
import { contrastRatio } from '../lib/whiteLabel'

const css = readFileSync('src/index.css', 'utf8')
const layout = readFileSync('src/components/Layout.tsx', 'utf8')

describe('role identities (charter §3, owner-approved Dec 15)', () => {
  it('each role resolves to its own stable world', () => {
    expect(roleIdentity('ORGANIZATION_OWNER').key).toBe('owner')
    expect(roleIdentity('TEACHER').key).toBe('teacher')
    expect(roleIdentity('STUDENT').key).toBe('student')
    expect(roleIdentity('PARENT').key).toBe('parent')
    expect(roleIdentity('ASSISTANT').key).toBe('assistant')
    expect(roleIdentity('ADMIN').key).toBe('admin')
    const keys = [
      'ORGANIZATION_OWNER',
      'TEACHER',
      'STUDENT',
      'PARENT',
      'ASSISTANT',
      'ADMIN',
    ].map((r) => roleIdentity(r as never).className)
    expect(new Set(keys).size).toBe(6)
  })

  it('real membership beats super-admin; support context is distinct', () => {
    expect(roleIdentity('ORGANIZATION_OWNER', true).key).toBe('owner')
    expect(roleIdentity(null, true).key).toBe('platform')
    expect(roleIdentity('SUPER_ADMIN', true).key).toBe('platform')
  })

  it('shell applies the identity scope + signature, white-label kept', () => {
    expect(layout).toContain('data-role-identity={identity.key}')
    expect(layout).toContain('identity.className')
    expect(layout).toContain('bb-role-signature')
    // Org name/logo still render inside the role world.
    expect(layout).toContain('OrgMark')
    expect(layout).toContain('shellName')
  })

  it('every world has its own token scope in index.css', () => {
    for (const cls of [
      'role-id-owner',
      'role-id-teacher',
      'role-id-student',
      'role-id-parent',
      'role-id-assistant',
      'role-id-admin',
      'role-id-platform',
    ]) {
      expect(css).toContain(`.${cls}`)
    }
    // Distinct hero/dock/radius signatures, not just a renamed label.
    expect(css).toContain('--hero-bg:#3b1d66') // teacher lavender-violet
    expect(css).toContain('--hero-bg:#7c3428') // parent warm peach-brown
    expect(css).toContain('--hero-bg:#14532d') // assistant task green
    expect(css).toContain('--hero-bg:#111827') // admin mono
    expect(css).toContain('--radius-card:2.25rem') // student circles
    expect(css).toContain('--radius-card:.9rem') // admin precise corners
  })

  it('role accent/hero pairs clear WCAG AA', () => {
    // white text on each accent/hero fill
    for (const fill of ['#2b124c', '#4a2a7a', '#5b21b6', '#8a3b2e', '#14532d', '#111827']) {
      expect(contrastRatio('#ffffff', fill)).toBeGreaterThanOrEqual(4.5)
    }
    // accent-soft text on accent-soft fill
    expect(contrastRatio('#3b1d66', '#e9e2fb')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#4c1d95', '#efe4fb')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#6d2a20', '#fbeadd')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#14532d', '#e2f0e4')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#111827', '#e7e7ea')).toBeGreaterThanOrEqual(4.5)
  })
})
