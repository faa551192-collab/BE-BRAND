// Phase 3.5 Batch E — subscription coming-soon (owner decision E1b).
// The pilot is free; paid purchase is not built. The screen must show
// an honest coming-soon state, no purchase buttons, and call no API.
import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

window.matchMedia = window.matchMedia ?? ((q: string) => ({
  matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
} as MediaQueryList))

const apiMock = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({}))
vi.mock('../lib/api', () => ({
  api: (...a: unknown[]) => apiMock(...(a as [])),
  qs: () => '',
}))
const useApiMock = vi.fn(() => ({ data: null, error: null, loading: false, reload: vi.fn() }))
vi.mock('../lib/hooks', () => ({ useApi: () => useApiMock() }))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ orgId: 'org-1', role: 'ORGANIZATION_OWNER', user: { full_name: 'أحمد محمد' } }),
}))

import { Subscription } from '../pages/admin'

beforeEach(() => { apiMock.mockClear(); useApiMock.mockClear() })

describe('Batch E subscription — coming soon, free pilot', () => {
  it('shows coming soon and the free-trial wording', () => {
    render(<Subscription/>)
    expect(screen.getByText('قريبًا')).toBeInTheDocument()
    expect(screen.getAllByText(/الاشتراك قيد التطوير — البايلوت مجاني حاليًا/).length).toBeGreaterThan(0)
    expect(screen.getByText(/الاستخدام الحالي خلال فترة التجربة مجاني/)).toBeInTheDocument()
  })

  it('has no purchase buttons and no price offer', () => {
    render(<Subscription/>)
    expect(screen.queryByRole('button', { name: /شراء|اشترك|ترقية|buy|subscribe|upgrade/i }))
      .not.toBeInTheDocument()
    expect(screen.queryByText(/399|699|1,299/)).not.toBeInTheDocument()
  })

  it('calls no API at all on open (no purchase endpoint)', () => {
    render(<Subscription/>)
    expect(apiMock).not.toHaveBeenCalled()
    expect(useApiMock).not.toHaveBeenCalled()
  })
})
