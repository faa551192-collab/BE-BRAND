// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sw = readFileSync('src/sw.ts', 'utf8')
const main = readFileSync('src/main.tsx', 'utf8')
const serve = JSON.parse(readFileSync('public/serve.json', 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

describe('service worker update path (cream-shell regression)', () => {
  it('navigation fetch bypasses HTTP cache and only caches OK HTML shells', () => {
    expect(sw).toContain("fetch(event.request, { cache: 'no-store' })")
    expect(sw).toContain('res.ok')
    expect(sw).toContain("includes('text/html')")
  })

  it('registration failures are surfaced, never silent', () => {
    expect(main).toContain('onRegisterError')
    expect(main).toContain('onNeedReload')
  })

  it('shell files are no-cache and hashed assets immutable', () => {
    const cacheFor = (source: string) =>
      serve.headers
        .find((entry) => entry.source === source)
        ?.headers.find((header) => header.key === 'Cache-Control')?.value
    expect(cacheFor('sw.js')).toContain('no-store')
    expect(cacheFor('index.html')).toContain('no-store')
    expect(cacheFor('assets/**')).toContain('immutable')
  })
})
