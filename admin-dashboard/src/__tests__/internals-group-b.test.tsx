/**
 * Frontend internals wave, group B (Finance / Exams / Homework /
 * Lessons): zero manual api() in the pages, gated finance reads
 * (monthly summary is owner-only — supervision never requests it),
 * mutations invalidate their resource family, and the finance
 * privacy redaction renders exactly as before (status only, no
 * amounts, for non-owners).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider } from '../lib/i18n'
import { queryClient } from '../lib/queryClient'
import {
  useMonthlySummaryTab,
  useRecordPayment,
} from '../lib/queries-finance'
import Finance from '../pages/Finance'

const ORG_ID = 'org-b1'
const auth = vi.hoisted(() => ({ isOwner: true }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    org: { organizationId: ORG_ID, role: auth.isOwner ? 'ORGANIZATION_OWNER' : 'ASSISTANT' },
    isOwner: auth.isOwner,
  }),
}))

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  localStorage.clear()
  auth.isOwner = true
})
afterEach(() => vi.unstubAllGlobals())

// --- grep gates ---------------------------------------------------------------

describe('group B grep gates', () => {
  const sources = import.meta.glob(
    [
      '../pages/Finance.tsx',
      '../pages/Exams.tsx',
      '../pages/Homework.tsx',
      '../pages/Lessons.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>
  const pages = Object.entries(sources).map(([path, text]) => ({ path, text }))

  it('zero manual api()/fetch()/uploadWithProgress in the four pages', () => {
    for (const page of pages) {
      expect(page.text, page.path).not.toMatch(/\bapi[<(]/)
      expect(page.text, page.path).not.toMatch(/\bfetch\(/)
      expect(page.text, page.path).not.toMatch(/uploadWithProgress/)
    }
  })

  it('money goes through lib/format (no formatEgp, no manual piasters math)', () => {
    for (const page of pages) {
      expect(page.text, page.path).not.toMatch(/formatEgp/)
      expect(page.text, page.path).not.toMatch(
        /(piasters|amount|fee|balance)[^\n]*(\/\s*100|\*\s*100)\b/i,
      )
    }
  })

  it('red is danger/brand only (no raw red-* palette classes)', () => {
    for (const page of pages) {
      expect(page.text, page.path).not.toMatch(/\b(bg|text|ring|border)-red-\d/)
    }
  })
})

// --- gated finance reads -------------------------------------------------------

describe('useMonthlySummaryTab gate', () => {
  it('never requests amounts while disabled (supervision), fetches when enabled', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input))
        return json({
          year: 2026, month: 12, income_piasters: 100,
          total_expected_piasters: 0, total_collected_piasters: 0,
          total_remaining_piasters: 0, per_group: [],
        })
      }),
    )
    function Probe({ enabled }: { enabled: boolean }) {
      const q = useMonthlySummaryTab(ORG_ID, 2026, 12, enabled)
      return <p>{q.isSuccess ? 'ready' : q.fetchStatus}</p>
    }
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <Probe enabled={false} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByText('idle')).toBeTruthy())
    expect(urls).toHaveLength(0)

    rerender(
      <QueryClientProvider client={client}>
        <Probe enabled />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('ready')).toBeTruthy()
    expect(urls.some((u) => u.includes('/finance/monthly-summary'))).toBe(true)
  })
})

// --- mutation invalidation ------------------------------------------------------

describe('useRecordPayment', () => {
  it('posts with an idempotency key and invalidates the fees family', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('/auth/csrf')) return json({ csrf_token: 'x' })
        seen.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
        })
        return json({ id: 'p1' }, 201)
      }),
    )
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['fees', ORG_ID, '/fees', { page: 1 }], {
      items: [], total: 0, page: 1, per_page: 20,
    })
    function Probe() {
      const m = useRecordPayment(ORG_ID)
      return (
        <button
          onClick={() =>
            void m.mutateAsync({ feeId: 'f1', amount: 15000, method: 'cash' })
          }
        >
          pay
        </button>
      )
    }
    render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    )
    screen.getByText('pay').click()
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0].url).toContain('/fees/f1/payments')
    expect(seen[0].headers['Idempotency-Key']).toBeTruthy()
    await waitFor(() =>
      expect(
        client.getQueryState(['fees', ORG_ID, '/fees', { page: 1 }])
          ?.isInvalidated,
      ).toBe(true),
    )
  })
})

// --- finance privacy rendering --------------------------------------------------

function installFinanceFetch() {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url.includes('/students')) {
        return json({ items: [], total: 0, page: 1, per_page: 100 })
      }
      if (url.includes('/fees')) {
        return json({
          items: [
            {
              id: 'f1', organization_id: ORG_ID, student_id: 's1',
              student_name: 'أحمد محمد',
              // Backend redaction: null amounts for supervision.
              amount: auth.isOwner ? 15000 : null,
              currency: 'EGP', due_date: null, description: null,
              status: 'unpaid',
              paid: auth.isOwner ? 0 : null,
              balance: auth.isOwner ? 15000 : null,
              created_at: '', updated_at: '',
            },
          ],
          total: 1, page: 1, per_page: 20,
        })
      }
      return json({ error: { code: 'not_found', message: 'no' } }, 404)
    }),
  )
  return urls
}

function renderFinance() {
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <Finance />
      </LanguageProvider>
    </QueryClientProvider>,
  )
}

describe('Finance privacy (preserved exactly)', () => {
  it('owner sees amounts in ج.م and the monthly-summary tab', async () => {
    const urls = installFinanceFetch()
    renderFinance()
    expect(await screen.findByText('أحمد محمد')).toBeTruthy()
    expect(screen.getAllByText(/150 ج\.م/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /الملخص الشهري/ })).toBeTruthy()
    // Summary amounts are not requested until the tab opens.
    expect(urls.some((u) => u.includes('monthly-summary'))).toBe(false)
  })

  it('supervision sees status only: no amounts, no summary tab, no summary request', async () => {
    auth.isOwner = false
    const urls = installFinanceFetch()
    renderFinance()
    expect(await screen.findByText('أحمد محمد')).toBeTruthy()
    expect(screen.getAllByText('غير مدفوع').length).toBeGreaterThan(0)
    expect(screen.queryByText(/ج\.م/)).toBeNull()
    expect(screen.queryByRole('button', { name: /الملخص الشهري/ })).toBeNull()
    expect(urls.some((u) => u.includes('monthly-summary'))).toBe(false)
  })
})
