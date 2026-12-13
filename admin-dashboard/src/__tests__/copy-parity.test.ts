import { describe, expect, it } from 'vitest'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'

const src = readFileSync('src/lib/i18n.tsx', 'utf-8')
const arStart = src.indexOf('\n  ar: {')
const enStart = src.indexOf('\n  en: {')
const ar = src.slice(arStart, enStart)
const en = src.slice(enStart, src.indexOf('\n  },\n}', enStart))

function parse(block: string) {
  const map = new Map<string, string>()
  const re = /^\s{4}(\w+):\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),?$/gm
  for (const m of block.matchAll(re)) map.set(m[1], m[2] ?? m[3] ?? '')
  return map
}

describe('copy parity (professional copywriting pass)', () => {
  const A = parse(ar)
  const E = parse(en)

  it('every Arabic key has an English twin and vice versa', () => {
    expect([...A.keys()].filter((k) => !E.has(k))).toEqual([])
    expect([...E.keys()].filter((k) => !A.has(k))).toEqual([])
    expect(A.size).toBeGreaterThan(1400)
  })

  it('no empty strings in either language', () => {
    expect([...A].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([])
    expect([...E].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([])
  })

  it('placeholders match between languages', () => {
    const bad: string[] = []
    for (const [k, v] of A) {
      const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
      if (ph(v) !== ph(E.get(k) ?? '')) bad.push(k)
    }
    expect(bad).toEqual([])
  })

  it('no raw internal codes leak into user copy', () => {
    const raw = /SUPER_ADMIN|Idempotency|\bslug\b|soft delete/i
    expect([...A].filter(([, v]) => raw.test(v)).map(([k]) => k)).toEqual([])
    expect([...E].filter(([, v]) => raw.test(v)).map(([k]) => k)).toEqual([])
  })
})
