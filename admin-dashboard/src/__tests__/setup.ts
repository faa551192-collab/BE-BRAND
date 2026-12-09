import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { queryClient } from '../lib/queryClient'

// jsdom has no window.matchMedia (the theme provider reads it for the
// OS dark-mode preference) — stub it to "light" by default; individual
// tests can override it via vi.stubGlobal('matchMedia', ...).
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

// Phase H1: TanStack Query caches by query key across renders. Tests
// share one org id, so a page cached in one test would leak into the
// next — clear the whole cache after every test.
afterEach(() => {
  queryClient.clear()
})
