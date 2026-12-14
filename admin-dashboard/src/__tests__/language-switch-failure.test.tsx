/**
 * A language switch whose English chunk cannot load (offline /
 * stale cache) must tell the user and stay in Arabic — the old
 * `.catch(() => {})` made the button look dead. The English table
 * module is mocked to throw so the dynamic import rejects.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({
  toast: { error: toastError, success: vi.fn(), info: vi.fn() },
}))
vi.mock('../lib/strings-en', () => {
  throw new Error('chunk load failed')
})

import { LanguageProvider, useLang } from '../lib/i18n'

function Probe() {
  const { t, lang, toggle, switching } = useLang()
  return (
    <button type="button" onClick={toggle} disabled={switching}>
      {lang}:{t.loading}
    </button>
  )
}

beforeEach(() => {
  localStorage.clear()
  toastError.mockClear()
})

describe('language switch failure', () => {
  it('toasts and stays in Arabic when the English chunk fails', async () => {
    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button'))
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button')).toHaveTextContent('ar:جارٍ التحميل…')
    expect(screen.getByRole('button')).not.toBeDisabled()
  })
})
