/**
 * Pre-launch screens audit (Dec 13) regression guards:
 * - pickers/rosters must not truncate at the backend per_page cap
 *   (50) in a 200-student org;
 * - English backend errors never reach the Arabic UI raw;
 * - Pagination never shows a page past the last page.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, api, fetchAllBarePages, fetchAllPages } from '../lib/api'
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

  it('throws instead of silently truncating past the page guard', async () => {
    const fetchPage = vi.fn(async () => ({
      items: Array.from({ length: 50 }, (_, i) => i),
      total: 6001,
    }))
    await expect(fetchAllPages(fetchPage)).rejects.toMatchObject({
      code: 'list_too_large',
    })
    // Only page 1 was needed to know the list is too large.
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

  it('throws instead of silently truncating at the page guard', async () => {
    const fetchPage = vi.fn(async (page: number) =>
      Array.from({ length: 50 }, (_, i) => `${page}-${i}`),
    )
    await expect(fetchAllBarePages(fetchPage, 50, 3)).rejects.toMatchObject({
      code: 'list_too_large',
    })
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })
})

describe('api timeout (Phase A C8)', () => {
  it('aborts a hung request with an Arabic ApiError', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            )
          }),
      )
      vi.stubGlobal('fetch', fetchMock)
      const pending = api('/students')
      const assertion = expect(pending).rejects.toBeInstanceOf(ApiError)
      await vi.advanceTimersByTimeAsync(20_000)
      await assertion
      await expect(pending).rejects.toMatchObject({ code: 'timeout' })
      expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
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
    expect(document.body.textContent?.replace(/[\u2068\u2069]/g,'')).toContain('صفحة 9 من 9')
  })
})
