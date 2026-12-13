/**
 * 3,000-student scale guards (Prep1/2/3 × 1,000, ~60 groups):
 * - student selection is ONE debounced server search
 *   (per_page=20), never fetch-all into a <select>;
 * - a general exam never fetches the whole org as a marks roster;
 * - Reports hero count is a per_page=1 total, not a truncated
 *   fetch-all length;
 * - fetchAllPages (now only bounded lists) covers 3,000 rows
 *   without the old silent 2,000 truncation and without bursting
 *   59 parallel requests;
 * - group rosters render one client page, not 100 rows.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StudentPicker } from '../components/StudentPicker'
import { useClientPage } from '../components/ui'
import { api, fetchAllPages } from '../lib/api'
import { LanguageProvider } from '../lib/i18n'
import { useReportPickers } from '../lib/queries-admin'
import { useExamEnrollments } from '../lib/queries-finance'
import type { Exam, Student } from '../lib/types'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const ORG = 'org-3000'

const student = (i: number): Student =>
  ({
    id: `s${i}`,
    organization_id: ORG,
    branch_id: 'b1',
    full_name: `طالب ${i}`,
    phone: null,
    parent_phone: null,
    grade_level: 'prep1',
    notes: null,
    code: `C${i}`,
  }) as Student

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  )
}
const client = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

beforeEach(() => {
  apiMock.mockReset()
})

describe('StudentPicker at 3,000 students', () => {
  it('fetches nothing until opened, then one per_page=20 page (max 20 DOM rows)', async () => {
    apiMock.mockResolvedValue({
      items: Array.from({ length: 20 }, (_, i) => student(i)),
      total: 3000,
      page: 1,
      per_page: 20,
    })
    render(
      <StudentPicker orgId={ORG} value="" onChange={() => {}} />,
      { wrapper: wrapper(client()) },
    )
    expect(apiMock).not.toHaveBeenCalled()

    fireEvent.focus(screen.getByRole('combobox'))
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(20))
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock.mock.calls[0][0]).toContain('/students?')
    expect(apiMock.mock.calls[0][0]).toContain('per_page=20')
    expect(apiMock.mock.calls[0][0]).toContain('&page=1&')
    // Truncation is announced, not silent: refine-search hint.
    expect(screen.getByText(/3000/)).toBeInTheDocument()
  })

  it('debounces typing into one q= search and reports the pick', async () => {
    vi.useFakeTimers()
    try {
      apiMock.mockImplementation(async (path: string) => ({
        items: path.includes('q=') ? [student(2999)] : [student(1)],
        total: path.includes('q=') ? 1 : 3000,
        page: 1,
        per_page: 20,
      }))
      const onChange = vi.fn()
      render(<StudentPicker orgId={ORG} value="" onChange={onChange} />, {
        wrapper: wrapper(client()),
      })
      const input = screen.getByRole('combobox')
      fireEvent.focus(input)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      fireEvent.change(input, { target: { value: 'ط' } })
      fireEvent.change(input, { target: { value: 'طالب 2999' } })
      // No search request per keystroke.
      expect(
        apiMock.mock.calls.filter((c) => String(c[0]).includes('q=')),
      ).toHaveLength(0)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(350)
      })
      const searches = apiMock.mock.calls.filter((c) =>
        String(c[0]).includes('q='),
      )
      expect(searches).toHaveLength(1)
      expect(decodeURIComponent(String(searches[0][0]).replace(/\+/g, ' '))).toContain('q=طالب 2999')
      expect(String(searches[0][0])).toContain('per_page=20')

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      fireEvent.click(screen.getByText('طالب 2999'))
      expect(onChange).toHaveBeenCalledWith(
        's2999',
        expect.objectContaining({ id: 's2999' }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('typing after a pick invalidates the selection', async () => {
    apiMock.mockResolvedValue({ items: [], total: 0, page: 1, per_page: 20 })
    const onChange = vi.fn()
    render(<StudentPicker orgId={ORG} value="s1" onChange={onChange} />, {
      wrapper: wrapper(client()),
    })
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'طالب آخر' },
    })
    expect(onChange).toHaveBeenCalledWith('', null)
  })
})

describe('general exam marks roster', () => {
  it('never fetches org students for a general exam', async () => {
    apiMock.mockResolvedValue([])
    const exam = { id: 'e1', group_id: null } as Exam
    const { result } = renderHook(() => useExamEnrollments(ORG, exam), {
      wrapper: wrapper(client()),
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual([])
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('group exam still loads the whole 100-student roster (2 pages)', async () => {
    apiMock.mockImplementation(async (path: string) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page'))
      return Array.from({ length: page <= 2 ? 50 : 0 }, (_, i) => ({
        group_id: 'g1',
        student_id: `s${(page - 1) * 50 + i}`,
        full_name: `طالب ${(page - 1) * 50 + i}`,
        grade_level: 'prep1',
        enrolled_at: '',
      }))
    })
    // 100 exactly = two full pages + one empty page probe.
    const exam = { id: 'e1', group_id: 'g1' } as Exam
    const { result } = renderHook(() => useExamEnrollments(ORG, exam), {
      wrapper: wrapper(client()),
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toHaveLength(100)
    expect(apiMock.mock.calls.every((c) => String(c[0]).includes('/enrollments'))).toBe(true)
  })
})

describe('Reports pickers at 3,000 students', () => {
  it('staff count is one per_page=1 total; no student list is fetched', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/students'))
        return { items: [student(1)], total: 3000, page: 1, per_page: 1 }
      if (path.startsWith('/groups'))
        return { items: [], total: 60, page: 1, per_page: 50 }
      throw new Error(`unexpected ${path}`)
    })
    const { result } = renderHook(
      () => useReportPickers(ORG, { isStudent: false, isParent: false }),
      { wrapper: wrapper(client()) },
    )
    await waitFor(() => expect(result.current.studentCount).toBe(3000))
    expect(result.current.students).toEqual([])
    const studentCalls = apiMock.mock.calls.filter((c) =>
      String(c[0]).startsWith('/students'),
    )
    expect(studentCalls).toHaveLength(1)
    expect(String(studentCalls[0][0])).toContain('per_page=1')
  })
})

describe('fetchAllPages bounded lists', () => {
  it('covers 3,000 rows (no 2,000 truncation) with ≤6 in flight', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const fetchPage = vi.fn(async (page: number) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight -= 1
      return {
        items: Array.from({ length: 50 }, (_, i) => (page - 1) * 50 + i),
        total: 3000,
      }
    })
    const items = await fetchAllPages(fetchPage)
    expect(items).toHaveLength(3000)
    expect(items[2999]).toBe(2999)
    expect(fetchPage).toHaveBeenCalledTimes(60)
    expect(maxInFlight).toBeLessThanOrEqual(6)
  })
})

describe('group roster client pagination', () => {
  it('renders 25 of 100 and pages through the rest', () => {
    const roster = Array.from({ length: 100 }, (_, i) => i)
    const { result } = renderHook(() => useClientPage(roster, 25))
    expect(result.current.pageItems).toHaveLength(25)
    expect(result.current.total).toBe(100)
    act(() => result.current.setPage(4))
    expect(result.current.pageItems[0]).toBe(75)
    expect(result.current.pageItems).toHaveLength(25)
  })
})
