/**
 * Phase 17 Step 8 (D-03): httpOnly cookie auth + CSRF, frontend side.
 * Proves the api client never touches localStorage for tokens, sends
 * `credentials: 'include'` on every call, attaches the CSRF header on
 * writes (read from the readable CSRF cookie), and silently refreshes
 * once on a 401 before retrying. The backend is mocked at the fetch
 * level; the real backend proves the same contract in
 * backend/tests/test_cookies_csrf.py.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, getCsrfToken, login, logout } from '../lib/api'
import App from '../App'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const ME_OWNER = {
  id: 'user-1',
  email: 'owner@example.com',
  full_name: 'مالك المنظمة',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'ORGANIZATION_OWNER' }],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function clearCsrfCookie() {
  document.cookie = 'be-brand-csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
}

beforeEach(() => {
  localStorage.clear()
  clearCsrfCookie()
})

afterEach(() => {
  vi.unstubAllGlobals()
  clearCsrfCookie()
})

describe('cookie api client', () => {
  it('login sends credentials and stores NO token in localStorage', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push({ url: String(input), init })
        if (String(input).endsWith('/auth/login')) {
          return jsonResponse({ status: 'ok', expires_in: 900 })
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )

    const session = await login('owner@example.com', 'secret123')
    expect(session).toEqual({ status: 'ok', expires_in: 900 })
    expect(seen).toHaveLength(1)
    expect(seen[0].init?.credentials).toBe('include')
    // The D-03 fix: no token ever lands in localStorage.
    expect(localStorage.getItem('be-brand-access-token')).toBeNull()
    expect(localStorage.getItem('be-brand-refresh-token')).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('writes attach the CSRF header from the cookie; reads do not', async () => {
    document.cookie = 'be-brand-csrf=csrf-abc-123; path=/'
    expect(getCsrfToken()).toBe('csrf-abc-123')

    const seen: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push({ url: String(input), init })
        return jsonResponse({ id: 's1' }, 201)
      }),
    )

    await api('/students', { method: 'POST', body: { full_name: 'Test' } })
    const write = seen[0]
    expect(write.init?.credentials).toBe('include')
    expect((write.init?.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'csrf-abc-123',
    )

    seen.length = 0
    await api('/students')
    expect(seen[0].init?.credentials).toBe('include')
    expect((seen[0].init?.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined()
  })

  it('a 401 triggers one silent cookie refresh and retries the call', async () => {
    let meCalls = 0
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push(`${init?.method ?? 'GET'} ${url}`)
        if (url.endsWith('/auth/refresh')) {
          expect(init?.credentials).toBe('include')
          return jsonResponse({ status: 'ok', expires_in: 900 })
        }
        if (url.endsWith('/auth/me')) {
          meCalls += 1
          if (meCalls === 1) {
            return jsonResponse(
              { error: { code: 'unauthorized', message: 'expired' } },
              401,
            )
          }
          return jsonResponse(ME_OWNER)
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )

    const me = await api<typeof ME_OWNER>('/auth/me')
    expect(me.email).toBe('owner@example.com')
    expect(meCalls).toBe(2)
    expect(calls.filter((c) => c.includes('/auth/refresh'))).toHaveLength(1)
  })

  it('a 401 with a failed refresh throws unauthorized (no infinite retry)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(
            { error: { code: 'unauthorized', message: 'expired' } },
            401,
          )
        }
        return jsonResponse(
          { error: { code: 'unauthorized', message: 'expired' } },
          401,
        )
      }),
    )
    await expect(api('/auth/me')).rejects.toMatchObject({ status: 401 })
  })

  it('logout POSTs with credentials and the CSRF header', async () => {
    document.cookie = 'be-brand-csrf=csrf-xyz; path=/'
    const seen: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push({ url: String(input), init })
        return jsonResponse({ status: 'ok' })
      }),
    )
    await logout()
    expect(seen).toHaveLength(1)
    expect(seen[0].url).toContain('/auth/logout')
    expect(seen[0].init?.credentials).toBe('include')
    expect((seen[0].init?.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'csrf-xyz',
    )
  })
})

describe('login page (cookie session)', () => {
  it('UI login leaves no token in localStorage', async () => {
    let loggedIn = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/login')) {
          loggedIn = true
          return jsonResponse({ status: 'ok', expires_in: 900 })
        }
        if (url.endsWith('/auth/me')) {
          return loggedIn
            ? jsonResponse(ME_OWNER)
            : jsonResponse(
                { error: { code: 'unauthorized', message: 'x' } },
                401,
              )
        }
        if (url.includes(`/organizations/${ORG_ID}`)) {
          return jsonResponse({
            id: ORG_ID,
            name: 'مركز النور',
            slug: 'al-nour',
            phone: null,
            address: 'منطي',
            subscription_status: 'active',
            settings: {},
          })
        }
        // Every other dashboard read: an empty page.
        return jsonResponse({ items: [], total: 0, page: 1, per_page: 20 })
      }),
    )
    vi.stubGlobal('scrollTo', vi.fn())
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByPlaceholderText('name@example.com'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    // Login succeeded: the login form leaves the screen.
    await waitFor(() =>
      expect(screen.queryByPlaceholderText('name@example.com')).toBeNull(),
    )
    expect(localStorage.getItem('be-brand-access-token')).toBeNull()
    expect(localStorage.getItem('be-brand-refresh-token')).toBeNull()
  })
})
