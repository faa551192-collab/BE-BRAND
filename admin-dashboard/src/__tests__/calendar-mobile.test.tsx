import { describe, expect, it } from 'vitest'
// @ts-expect-error node builtin in test env
import { readFileSync } from 'node:fs'

const src = readFileSync('src/pages/Calendar.tsx', 'utf-8')

describe('mobile calendar pattern', () => {
  it('event titles never render inside narrow mobile cells', () => {
    expect(src).toContain('hidden break-words')
    expect(src).toContain('sm:block')
    expect(src).toContain('sm:hidden')
    expect(src).toContain('TYPE_DOT')
  })
  it('cells are compact on mobile, roomy on desktop', () => {
    expect(src).toContain('min-h-12')
    expect(src).toContain('sm:min-h-20')
  })
})
