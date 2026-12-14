import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { queryClient } from '../lib/queryClient'
import { configure } from '@testing-library/react'

// findBy*/waitFor default to a 1s budget. Under full-suite parallelism
// (and other workers on the same VM) a heavy page mount legitimately
// takes longer than that, so tests that pass alone failed in the
// suite with "Unable to find…" — same reason testTimeout is 10s in
// vite.config.ts. 5s keeps real failures failing, just not on load.
configure({ asyncUtilTimeout: 5000 })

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
