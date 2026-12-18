import { describe, expect, it } from 'vitest'
import { seedHeaders } from '../../e2e/seed-headers'

// Regression Dec 18: Playwright global setup died with
// "fetch failed / other side closed" on the first fetch after the
// blocking link_demo_accounts execFileSync — the pooled keep-alive
// socket outlived uvicorn's 5s keep-alive. Seed calls must not pool.
describe('e2e global setup headers', () => {
  it('disables keep-alive pooling', () => {
    expect(seedHeaders().Connection).toBe('close')
  })
})
