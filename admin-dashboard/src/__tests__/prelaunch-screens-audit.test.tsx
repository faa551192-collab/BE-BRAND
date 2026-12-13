/**
 * Pre-launch screens audit (Dec 13) regression guards:
 * - pickers/rosters must not truncate at the backend per_page cap
 *   (50) in a 200-student org;
 * - English backend errors never reach the Arabic UI raw;
 * - Pagination never shows a page past the last page.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fetchAllBarePages, fetchAllPages } from '../lib/api'
import { apiErrorLabel, LanguageProvider } from '../lib/i18n'
import { STRING_TABLES } from '../lib/i18n-tables'
import { Pagination } from '../components/ui'

describe('fetchAllPages (200-student org, per_page cap 50)', () => {
  it('walks every page until total is covered', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      items: Array.from({ length: page < 4 ? 50 : 17 }, (_, i) => ({
        id: `${page}-${i}`,
      })),
      total: 167,
    }))
    const items = await fetchAllPages(fetchPage)
    expect(items).toHaveLength(167)
    expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([1, 2, 3, 4])
  })

  it('single page does not over-fetch', async () => {
    const fetchPage = vi.fn(async () => ({ items: [1, 2], total: 2 }))
    expect(await fetchAllPages(fetchPage)).toEqual([1, 2])
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })
})

describe('fetchAllBarePages (group enrollments roster)', () => {
  it('keeps going past 50 until a short page', async () => {
    const fetchPage = vi.fn(async (page: number) =>
      Array.from({ length: page < 3 ? 50 : 9 }, (_, i) => `${page}-${i}`),
    )
    const items = await fetchAllBarePages(fetchPage)
    expect(items).toHaveLength(109)
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })
})

describe('apiErrorLabel Arabic leak guard', () => {
  const t = STRING_TABLES.ar
  it('maps frequent backend messages', () => {
    expect(apiErrorLabel(t, 'Student not found.')).toBe(t.errNotFound)
    expect(apiErrorLabel(t, 'Current password is incorrect.')).toBe(
      t.errCurrentPasswordWrong,
    )
    expect(apiErrorLabel(t, 'The file is empty.')).toBe(t.errFileEmpty)
  })
  it('unmapped English falls back to generic Arabic, never raw', () => {
    expect(apiErrorLabel(t, 'Some internal detail exploded')).toBe(
      t.unknownError,
    )
  })
  it('Arabic messages pass through', () => {
    expect(apiErrorLabel(t, 'تم تأكيد دفع فودافون كاش')).toBe(
      'تم تأكيد دفع فودافون كاش',
    )
  })
})

describe('Pagination past-the-end guard', () => {
  it('clamps display when page exceeds last page', () => {
    render(
      <LanguageProvider>
        <Pagination page={10} perPage={20} total={167} onPage={() => {}} />
      </LanguageProvider>,
    )
    expect(screen.getByText(/صفحة 9 من 9/)).toBeInTheDocument()
  })
})
