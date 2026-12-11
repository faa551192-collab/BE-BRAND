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

beforeEach(async () => {
  localStorage.clear()
  clearCsrfCookie()
  // The CSRF token now lives in module memory; reset it between
  // tests the same way the app does — logout clears it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse({ status: 'ok' })),
  )
  await logout()
  vi.unstubAllGlobals()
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
        if (String(input).endsWith('/auth/csrf')) {
          return jsonResponse({ csrf_token: 'after-login' })
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )

    const session = await login('owner@example.com', 'secret123')
    expect(session).toEqual({ status: 'ok', expires_in: 900 })
    // Login, then one /auth/csrf re-sync (login rotates the cookie).
    expect(seen).toHaveLength(2)
    expect(seen[0].init?.credentials).toBe('include')
    expect(seen[1].url).toContain('/auth/csrf')
    expect(seen[1].init?.credentials).toBe('include')
    expect(getCsrfToken()).toBe('after-login')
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

describe('CSRF retry on 403 csrf_failed (Phase 21 Priority 1)', () => {
  // The live failure: saving a plan failed with 403 csrf_failed after
  // the CSRF cookie went stale mid-session. api() must force a fresh
  // token (expire the stale cookie first — GET /auth/csrf re-uses an
  // existing cookie token) and retry the write exactly once.
  // The mocked /auth/csrf below sets the cookie itself, as the real
  // server's Set-Cookie header would in a browser.
  function csrfRetryFetch(planCalls: Array<Record<string, string> | undefined>) {
    let planAttempts = 0
    let csrfCalls = 0
    return {
      fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          document.cookie = 'be-brand-csrf=fresh-token; path=/'
          return jsonResponse({ csrf_token: 'fresh-token' })
        }
        if (url.endsWith('/platform/plans')) {
          planAttempts += 1
          planCalls.push(init?.headers as Record<string, string> | undefined)
          return planAttempts === 1
            ? jsonResponse(
                { error: { code: 'csrf_failed', message: 'Missing or invalid CSRF token.' } },
                403,
              )
            : jsonResponse({ id: 'plan-1', name: 'Growth' }, 201)
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
      counts: () => ({ planAttempts, csrfCalls }),
    }
  }

  it('a write refused with 403 csrf_failed succeeds after re-mint + one retry', async () => {
    document.cookie = 'be-brand-csrf=stale-token; path=/'
    const planCalls: Array<Record<string, string> | undefined> = []
    const { fetch, counts } = csrfRetryFetch(planCalls)
    vi.stubGlobal('fetch', fetch)

    const plan = await api<{ id: string }>('/platform/plans', {
      method: 'POST',
      body: { name: 'Growth' },
    })
    expect(plan).toEqual({ id: 'plan-1', name: 'Growth' })
    expect(counts()).toEqual({ planAttempts: 2, csrfCalls: 1 })
    // First attempt used the stale token, the retry the fresh one.
    expect(planCalls[0]?.['X-CSRF-Token']).toBe('stale-token')
    expect(planCalls[1]?.['X-CSRF-Token']).toBe('fresh-token')
  })

  it('a second consecutive 403 csrf_failed surfaces the error (no infinite retry)', async () => {
    document.cookie = 'be-brand-csrf=stale-token; path=/'
    let planAttempts = 0
    let csrfCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          document.cookie = 'be-brand-csrf=fresh-token; path=/'
          return jsonResponse({ csrf_token: 'fresh-token' })
        }
        if (url.endsWith('/platform/plans')) {
          planAttempts += 1
          return jsonResponse(
            { error: { code: 'csrf_failed', message: 'Missing or invalid CSRF token.' } },
            403,
          )
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )

    await expect(
      api('/platform/plans', { method: 'POST', body: { name: 'Growth' } }),
    ).rejects.toMatchObject({ status: 403, code: 'csrf_failed' })
    expect(planAttempts).toBe(2)
    expect(csrfCalls).toBe(1)
  })

  it('a non-CSRF 403 is NOT retried', async () => {
    document.cookie = 'be-brand-csrf=stale-token; path=/'
    let planAttempts = 0
    let csrfCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          return jsonResponse({ csrf_token: 'fresh-token' })
        }
        if (url.endsWith('/platform/plans')) {
          planAttempts += 1
          return jsonResponse(
            { error: { code: 'forbidden', message: 'Not allowed.' } },
            403,
          )
        }
        return jsonResponse({ error: { code: 'not_found', message: 'x' } }, 404)
      }),
    )

    await expect(
      api('/platform/plans', { method: 'POST', body: { name: 'Growth' } }),
    ).rejects.toMatchObject({ status: 403, code: 'forbidden' })
    expect(planAttempts).toBe(1)
    expect(csrfCalls).toBe(0)
  })

  it('logout clears every CacheStorage entry (Phase 21 privacy fix)', async () => {
    document.cookie = 'be-brand-csrf=csrf-xyz; path=/'
    const deleted: string[] = []
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => ['be-brand-api', 'workbox-precache-v2']),
      delete: vi.fn(async (name: string) => {
        deleted.push(name)
        return true
      }),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ status: 'ok' })),
    )
    await logout()
    expect(deleted.sort()).toEqual(['be-brand-api', 'workbox-precache-v2'])
  })
})

describe('cross-site CSRF (production topology)', () => {
  // Live topology: frontend be-brand-production.up.railway.app, API
  // be-brand-api-production.up.railway.app. up.railway.app is a
  // public suffix, so they are different sites and document.cookie
  // on the frontend origin can NEVER see the API-origin CSRF cookie
  // (the mocks below therefore never set a cookie). The token must
  // come from the GET /auth/csrf response body and live in memory.
  // Regression: the owner hit "Missing or invalid CSRF token"
  // saving org identity settings live — every write 403'd.
  it('write carries the header from the /auth/csrf body with an empty document.cookie', async () => {
    expect(document.cookie).not.toContain('be-brand-csrf')
    let csrfCalls = 0
    const seen: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        seen.push({ url, init })
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          return jsonResponse({ csrf_token: 'body-token' })
        }
        return jsonResponse({ id: 's1' }, 201)
      }),
    )

    await api('/students', { method: 'POST', body: { full_name: 'Test' } })
    const write = seen.find((s) => s.url.endsWith('/students'))
    expect((write?.init?.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'body-token',
    )
    expect(getCsrfToken()).toBe('body-token')

    // Second write reuses the in-memory token — no extra fetch.
    await api('/students', { method: 'POST', body: { full_name: 'Test 2' } })
    expect(csrfCalls).toBe(1)
  })

  it('403 csrf_failed re-fetches the body token and retries once', async () => {
    let csrfCalls = 0
    let writeAttempts = 0
    const writeHeaders: Array<Record<string, string> | undefined> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          // Cookie rotated between the two calls (e.g. login in
          // another tab): the body reflects the current cookie.
          return jsonResponse({
            csrf_token: csrfCalls === 1 ? 'stale-body' : 'current-body',
          })
        }
        writeAttempts += 1
        writeHeaders.push(init?.headers as Record<string, string> | undefined)
        return writeAttempts === 1
          ? jsonResponse(
              { error: { code: 'csrf_failed', message: 'Missing or invalid CSRF token.' } },
              403,
            )
          : jsonResponse({ ok: true })
      }),
    )

    const out = await api<{ ok: boolean }>('/organizations/1/identity', {
      method: 'PUT',
      body: { name: 'x' },
    })
    expect(out).toEqual({ ok: true })
    expect(writeAttempts).toBe(2)
    expect(csrfCalls).toBe(2)
    expect(writeHeaders[0]?.['X-CSRF-Token']).toBe('stale-body')
    expect(writeHeaders[1]?.['X-CSRF-Token']).toBe('current-body')
  })

  it('login refreshes the in-memory token; logout clears it', async () => {
    let csrfCalls = 0
    const seen: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        seen.push({ url, init })
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1
          return jsonResponse({
            csrf_token: csrfCalls === 1 ? 'pre-login' : 'post-login',
          })
        }
        if (url.endsWith('/auth/login')) {
          return jsonResponse({ status: 'ok', expires_in: 900 })
        }
        if (url.endsWith('/auth/logout')) {
          return jsonResponse({ status: 'ok' })
        }
        return jsonResponse({ id: 's1' }, 201)
      }),
    )

    // A write before login caches the pre-login token in memory.
    await api('/students', { method: 'POST', body: {} })
    expect(getCsrfToken()).toBe('pre-login')

    // Login rotates the cookie; the client must re-sync, and the
    // next write must carry the post-login token with no extra fetch.
    await login('owner@example.com', 'secret123')
    expect(getCsrfToken()).toBe('post-login')
    seen.length = 0
    await api('/students', { method: 'POST', body: {} })
    expect(csrfCalls).toBe(2)
    expect(
      (seen[0].init?.headers as Record<string, string>)['X-CSRF-Token'],
    ).toBe('post-login')

    // Logout drops the in-memory token (cookie is empty cross-site).
    await logout()
    expect(getCsrfToken()).toBeNull()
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
