// Real API client for the BE BRAND backend (FastAPI, /api/v1).
// No mock data: every call hits the backend. Errors use the backend envelope
// {"error": {"code", "message"}}.
//
// Phase 17 Step 8 (D-03): tokens live in httpOnly cookies now, NEVER in
// localStorage and NEVER in a JSON body — JavaScript cannot read a
// httpOnly cookie, so an XSS flaw can no longer steal the session.
// - Every request sends `credentials: 'include'` so the browser
//   attaches the cookies (same-origin in dev via the Vite /api proxy;
//   cross-origin in production via CORS allow-credentials + an
//   explicit allowed origin).
// - Writes (POST/PUT/PATCH/DELETE) also send the CSRF token
//   (double-submit cookie: the CSRF cookie value echoed back in the
//   `X-CSRF-Token` header). Reads need none. The token is kept in
//   memory and read from the GET /auth/csrf response BODY — in
//   production the frontend and API are different sites
//   (*.up.railway.app subdomains; up.railway.app is a public
//   suffix), so document.cookie on the frontend origin can never
//   see the API-origin CSRF cookie. Reading it from document.cookie
//   (the old code) meant no header was ever sent live and every
//   write 403'd; locally it worked because cookies ignore ports.
// - A 401 triggers one silent refresh (POST /auth/refresh, cookie +
//   CSRF header) and a single retry. The client never sees a token.

import { fmt, translateOutsideReact } from './i18n'
import { clearAllCaches } from './cache'

export const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1'

const CSRF_COOKIE = 'be-brand-csrf'

export class ApiError extends Error {
  status: number
  code: string
  /** Backend envelope `details` (e.g. per-field 422 validation
   *  errors, per-row import errors) — preserved, never discarded. */
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

/**
 * Field-specific text for a generic 422 ("Validation failed."):
 * the backend sends pydantic details [{loc:["body",field], msg}];
 * composing "field: msg" into the message means every existing
 * caller that renders err.message (via apiErrorLabel, which
 * translates the pattern) names the exact field instead of a
 * generic error. Specific backend messages pass through untouched.
 */
function validationMessage(message: string, details: unknown): string {
  if (message !== 'Validation failed.' || !Array.isArray(details)) return message
  const parts: string[] = []
  for (const item of details) {
    if (!item || typeof item !== 'object') continue
    const { loc, msg } = item as { loc?: unknown; msg?: unknown }
    if (typeof msg !== 'string' || !msg) continue
    const field = Array.isArray(loc)
      ? [...loc].reverse().find((seg) => typeof seg === 'string' && !['body', 'query', 'path', 'header'].includes(seg))
      : undefined
    parts.push(field ? `${field}: ${msg}` : msg)
  }
  return parts.length > 0 ? parts.join('; ') : message
}

/** Hard ceiling for one API request (Phase A launch gap C8): on a
 *  weak Egyptian mobile connection a hung request must fail with a
 *  clear Arabic message instead of spinning forever. Uploads use
 *  XHR (progress) and are not capped here — large files on slow
 *  links legitimately take longer. */
export const API_TIMEOUT_MS = 20_000

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs: number = API_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (err) {
    // Our own abort (timeout) and a dropped connection both surface
    // as the same user-facing Arabic network error; callers already
    // render ApiError messages, so no raw English TypeError leaks.
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      err instanceof TypeError
    ) {
      throw new ApiError(0, 'timeout', translateOutsideReact('networkTimeout'))
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

function readError(body: unknown, status: number): ApiError {
  if (body && typeof body === 'object' && 'error' in body) {
    const err = (body as { error: { code?: string; message?: string; details?: unknown } }).error
    const message = err.message ?? translateOutsideReact('unknownError')
    return new ApiError(status, err.code ?? 'error', validationMessage(message, err.details), err.details)
  }
  return new ApiError(status, 'error', fmt(translateOutsideReact('serverError'), { status }))
}

/** The CSRF token, held in memory. The cookie itself lives on the
 *  API origin; cross-site (production) document.cookie cannot see
 *  it, so the value comes from the GET /auth/csrf response body,
 *  which the backend fills with the current cookie token. */
let csrfTokenMemory: string | null = null

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null
  for (const part of document.cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === CSRF_COOKIE) return decodeURIComponent(rest.join('='))
  }
  return null
}

/** Current CSRF token: memory first, same-origin cookie as a
 *  fallback (dev, where the Vite proxy makes them one origin). */
export function getCsrfToken(): string | null {
  return csrfTokenMemory ?? readCsrfCookie()
}

/** Fetch GET /auth/csrf and take the token from the JSON body
 *  ({"csrf_token": ...} — the backend returns the current cookie
 *  token, minting one only when the cookie is absent). Updates the
 *  in-memory copy. Never throws — returns null on failure and the
 *  real request below surfaces the error. */
async function fetchCsrfToken(): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`${API_URL}/auth/csrf`, { credentials: 'include' })
    const data: unknown = await res.json().catch(() => null)
    const token =
      data && typeof data === 'object' && 'csrf_token' in data
        ? (data as { csrf_token?: unknown }).csrf_token
        : null
    if (typeof token === 'string' && token) {
      csrfTokenMemory = token
      return token
    }
  } catch {
    // Offline / unreachable: fall through to the cookie fallback.
  }
  return readCsrfCookie()
}

/** Token for a write: memory, else same-origin cookie, else fetch
 *  it from /auth/csrf. Never throws. */
async function ensureCsrfToken(): Promise<string | null> {
  return getCsrfToken() ?? fetchCsrfToken()
}

/** Re-sync the in-memory token with the cookie after a 403
 *  csrf_failed (e.g. login in another tab rotated the cookie):
 *  GET /auth/csrf returns the cookie's current token in its body,
 *  so the retry's header matches the cookie the browser sends.
 *  (The old document.cookie expiry hack cannot work cross-site —
 *  the cookie is on the API origin.) Never throws. */
export async function forceRefreshCsrfToken(): Promise<string | null> {
  return fetchCsrfToken()
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

async function refreshSession(): Promise<boolean> {
  const attempt = async (csrf: string | null) => {
    const headers: Record<string, string> = {}
    if (csrf) headers['X-CSRF-Token'] = csrf
    return fetchWithTimeout(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers,
    })
  }
  // No CSRF prefetch: when there is no session the refresh answers
  // 401 straight away, and a wasted /auth/csrf round-trip on every
  // page load would double the mount cost. Only a 403 (the refresh
  // cookie exists but the CSRF cookie is missing, e.g. cleared
  // mid-session) mints a token and retries once.
  let res = await attempt(getCsrfToken())
  if (res.status === 403) {
    // The in-memory token may be stale against the cookie (rotated
    // elsewhere) — re-sync from /auth/csrf, not just ensure.
    const csrf = await forceRefreshCsrfToken()
    if (csrf) res = await attempt(csrf)
  }
  return res.ok
}

export interface RequestOptions {
  method?: string
  body?: unknown
  /** Extra headers (e.g. Idempotency-Key for payments). */
  headers?: Record<string, string>
  /** Set for FormData uploads (multipart). */
  formData?: FormData
  /** Retry once after a silent refresh on 401. */
  _retried?: boolean
  /** Retry once after a forced CSRF re-mint on 403 csrf_failed.
   *  Independent from _retried: a request may legitimately need
   *  both a 401 refresh and a CSRF retry. */
  _csrfRetried?: boolean
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (WRITE_METHODS.has(method)) {
    const csrf = await ensureCsrfToken()
    if (csrf) headers['X-CSRF-Token'] = csrf
  }

  let body: BodyInit | undefined
  if (options.formData) {
    body = options.formData
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }

  const res = await fetchWithTimeout(`${API_URL}${path}`, {
    method,
    headers,
    body,
    credentials: 'include',
  })

  if (res.status === 401 && !options._retried) {
    const refreshed = await refreshSession()
    if (refreshed) return api<T>(path, { ...options, _retried: true })
    throw new ApiError(401, 'unauthorized', translateOutsideReact('sessionExpired'))
  }

  // Phase 21 Priority 1: a write refused with 403 csrf_failed means
  // the CSRF cookie went stale mid-session (e.g. the 15-min access
  // token rotated under it). Force a fresh token and retry the exact
  // same request ONCE — same method/body/headers. A second
  // consecutive csrf_failed surfaces the error (no infinite loop),
  // and a non-CSRF 403 is never retried. Reads never reach here:
  // only writes carry a CSRF header, so only writes can fail this way.
  if (res.status === 403 && WRITE_METHODS.has(method) && !options._csrfRetried) {
    const contentType = res.headers.get('content-type') ?? ''
    if (contentType.includes('application/json')) {
      let data: unknown = null
      try {
        data = await res.json()
      } catch {
        // Non-JSON 403 body: data stays null, no CSRF retry.
      }
      let code: string | undefined
      if (data && typeof data === 'object' && 'error' in data) {
        code = (data as { error: { code?: string } }).error.code
      }
      if (code === 'csrf_failed') {
        const fresh = await forceRefreshCsrfToken()
        if (fresh) return api<T>(path, { ...options, _csrfRetried: true })
        // Re-mint failed: surface the original error, no retry loop.
      }
      // Non-CSRF 403, or csrf_failed with a failed re-mint: the
      // body is already consumed, so throw here (the generic
      // handling below would try to read it a second time).
      if (data !== null) throw readError(data, res.status)
      throw new ApiError(res.status, 'error', fmt(translateOutsideReact('serverError'), { status: res.status }))
    }
    // Non-JSON 403: body unread — fall through to generic handling.
  }

  if (res.status === 204) return undefined as T

  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const data: unknown = await res.json()
    if (!res.ok) throw readError(data, res.status)
    return data as T
  }

  if (!res.ok) throw new ApiError(res.status, 'error', fmt(translateOutsideReact('serverError'), { status: res.status }))
  return (await res.text()) as T
}

/** Build a query string, skipping null/undefined/empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const out = search.toString()
  return out ? `?${out}` : ''
}

/**
 * Fetch EVERY page of a paginated list (backend caps per_page at 50).
 * ONLY for bounded lists now: one group (50–100), a student's own
 * history, ~60 groups. Org-wide student selection must use the
 * server-side StudentPicker search instead — at 3,000 students
 * fetch-all was 60 requests and, with the old 40-page guard,
 * silently truncated at 2,000. Remaining pages load with bounded
 * concurrency (6) so a long own-history never bursts 59 parallel
 * requests at a low-end phone / free-tier backend. maxPages is a
 * runaway guard (120×50=6,000), not a product limit. Phase A (C7):
 * hitting the guard THROWS a clear Arabic error — silently
 * returning a partial list in a school system is worse than
 * failing loudly and telling the user to search/narrow instead.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; total: number }>,
  maxPages = 120,
): Promise<T[]> {
  const first = await fetchPage(1)
  const pageSize = first.items.length || 50
  if (first.total > maxPages * pageSize) {
    throw new ApiError(
      0,
      'list_too_large',
      fmt(translateOutsideReact('listTooLarge'), { total: first.total }),
    )
  }
  const pages = Math.ceil(first.total / pageSize)
  if (pages <= 1) return first.items
  const rest: { items: T[] }[] = new Array(pages - 1)
  let next = 2
  const workers = Array.from({ length: Math.min(6, pages - 1) }, async () => {
    while (next <= pages) {
      const page = next
      next += 1
      rest[page - 2] = await fetchPage(page)
    }
  })
  await Promise.all(workers)
  return [...first.items, ...rest.flatMap((p) => p.items)]
}

/** Same as fetchAllPages for bare-array endpoints that paginate
 *  without a total (group enrollments): keep going until a short
 *  page arrives. A group over 50 students otherwise loses the
 *  rest of its attendance/grades roster silently. Sequential by
 *  necessity (no total to plan from); group-bounded in practice. */
export async function fetchAllBarePages<T>(
  fetchPage: (page: number) => Promise<T[]>,
  pageSize = 50,
  maxPages = 120,
): Promise<T[]> {
  const out: T[] = []
  for (let page = 1; page <= maxPages; page += 1) {
    const items = await fetchPage(page)
    out.push(...items)
    if (items.length < pageSize) return out
  }
  // Every allowed page came back full: there may be more rows we
  // did not load. Throw (Phase A C7) instead of silently returning
  // a truncated roster.
  throw new ApiError(
    0,
    'list_too_large',
    fmt(translateOutsideReact('listTooLarge'), { total: out.length }),
  )
}

/** Login against the real backend. The session arrives as httpOnly
 *  cookies — nothing is stored in localStorage, and the response
 *  carries no token to store. */
export interface LoginResult {
  status: 'ok' | 'totp_required'
  expires_in: number
  /** Present only when status is 'totp_required': present it with a
   *  TOTP/recovery code at POST /auth/login/totp. No session yet. */
  challenge_token?: string
}

export function loginPayload(identifier: string, password: string) {
  // Arabic-Indic digits (\u0660-\u0669) typed on Arabic keyboards -> ASCII.
  const digits = identifier
    .trim()
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) =>
      String(d.charCodeAt(0) % 16),
    )
  const normalized = digits.includes('@')
    ? digits.toLowerCase()
    : digits.replace(/[\s()-]/g, '')
  // Never put a phone number in `email`: strict email validation on
  // that legacy field rejects phone login with 422. The current API
  // reads identifier/phone; email is sent only for an actual email.
  return normalized.includes('@')
    ? { identifier: normalized, email: normalized, password }
    : { identifier: normalized, phone: normalized, password }
}

/** True when a 422 is the stale-API "email: Field required": the
 *  deployed schema still requires the legacy email key, so the
 *  clean phone payload (no email key) is refused before auth. */
function isEmailRequiredError(err: ApiError): boolean {
  if (err.status !== 422) return false
  if (err.message.includes('email: Field required')) return true
  return (
    Array.isArray(err.details) &&
    err.details.some((item) => {
      if (!item || typeof item !== 'object') return false
      const { loc, type } = item as { loc?: unknown; type?: unknown }
      return (
        type === 'missing' &&
        Array.isArray(loc) &&
        loc[loc.length - 1] === 'email'
      )
    })
  )
}

export async function login(
  identifier: string,
  password: string,
): Promise<LoginResult> {
  const attempt = async (payload: Record<string, string | undefined>) => {
    const res = await fetchWithTimeout(`${API_URL}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data: unknown = await res.json().catch(() => null)
    if (!res.ok) throw readError(data, res.status)
    return data
  }
  const payload = loginPayload(identifier, password)
  let data: unknown
  try {
    data = await attempt(payload)
  } catch (err) {
    // Split deploy guard (live after the 28-file batch): frontend
    // shipped the phone payload but the live API still requires
    // the legacy `email` key, so phone login died on "email: Field
    // required". Retry ONCE with email carrying the phone number —
    // the phone-aware authenticate() resolves it as a phone. Only
    // this exact 422 retries; a 401/429/etc. surfaces untouched.
    // If the retry also 422s (that API validates email format too),
    // surface the original error, not the format complaint.
    if (
      !(err instanceof ApiError) ||
      !isEmailRequiredError(err) ||
      !('phone' in payload) ||
      !payload.phone
    ) {
      throw err
    }
    try {
      data = await attempt({ ...payload, email: payload.phone })
    } catch (retryErr) {
      if (retryErr instanceof ApiError && retryErr.status === 422) throw err
      throw retryErr
    }
  }
  // Login rotates the CSRF cookie (set_auth_cookies mints a fresh
  // token), so any in-memory token from before login is now stale.
  // Drop it and re-sync from /auth/csrf; if that fetch fails the
  // next write's ensureCsrfToken fetches it instead.
  csrfTokenMemory = null
  await fetchCsrfToken()
  const result = data as LoginResult
  return { ...result, status: result.status ?? 'ok' }
}

/** Second login step for 2FA accounts: challenge token + code ->
 *  session cookies (same CSRF re-sync as login). */
export async function loginTotp(
  challengeToken: string,
  code: string,
): Promise<LoginResult> {
  const res = await fetchWithTimeout(`${API_URL}/auth/login/totp`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge_token: challengeToken, code }),
  })
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw readError(data, res.status)
  csrfTokenMemory = null
  await fetchCsrfToken()
  const result = data as LoginResult
  return { ...result, status: result.status ?? 'ok' }
}

export async function logout(): Promise<void> {
  const csrf = await ensureCsrfToken()
  const headers: Record<string, string> = {}
  if (csrf) headers['X-CSRF-Token'] = csrf
  try {
    await fetchWithTimeout(`${API_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers,
    })
  } finally {
    // The server clears the cookies; drop the in-memory CSRF token
    // too so it can never be sent against a future session's cookie
    // (the selected-org preference lives in auth.tsx and is cleared
    // there).
    csrfTokenMemory = null
    // Phase 21 Priority 1: wipe every CacheStorage entry (the old
    // service worker cached API responses) so no student/finance
    // data stays retrievable from cache after logout. Never throws.
    try {
      await clearAllCaches()
    } catch {
      // Logout already succeeded; a cache failure must not undo it.
    }
  }
}

/** Generate a fresh idempotency key for a payment submission. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Upload with progress (internals wave): fetch() cannot report how
 * much of a request body has been sent, so uploads go through
 * XMLHttpRequest, whose upload.onprogress fires with loaded/total
 * bytes. Same contract as api(): credentials, CSRF header, one
 * silent-refresh retry on 401, one CSRF re-mint retry on 403
 * csrf_failed, ApiError envelope on failure.
 *
 * onProgress receives 0–100 (integer percent). It may fire with
 * 100 before the server answers — callers show "uploading" until
 * the promise settles, never success on 100 alone.
 */
export interface UploadProgressOptions {
  method?: string
  headers?: Record<string, string>
  onProgress?: (percent: number) => void
  _retried?: boolean
  _csrfRetried?: boolean
}

export async function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  options: UploadProgressOptions = {},
): Promise<T> {
  const method = options.method ?? 'POST'
  const csrf = await ensureCsrfToken()
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, `${API_URL}${path}`)
    xhr.withCredentials = true
    if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf)
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      xhr.setRequestHeader(name, value)
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.(
          Math.min(100, Math.round((event.loaded / event.total) * 100)),
        )
      }
    }
    xhr.onerror = () =>
      reject(
        new ApiError(0, 'network', translateOutsideReact('unknownError')),
      )
    xhr.onload = () => {
      void (async () => {
        if (xhr.status === 401 && !options._retried) {
          if (await refreshSession()) {
            resolve(
              await uploadWithProgress<T>(path, formData, {
                ...options,
                _retried: true,
              }),
            )
            return
          }
          reject(
            new ApiError(
              401,
              'unauthorized',
              translateOutsideReact('sessionExpired'),
            ),
          )
          return
        }
        let data: unknown = null
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : null
        } catch {
          // Non-JSON body: data stays null, no CSRF retry.
        }
        if (xhr.status === 403 && !options._csrfRetried) {
          const code =
            data && typeof data === 'object' && 'error' in data
              ? (data as { error: { code?: string } }).error.code
              : undefined
          if (code === 'csrf_failed' && (await forceRefreshCsrfToken())) {
            resolve(
              await uploadWithProgress<T>(path, formData, {
                ...options,
                _csrfRetried: true,
              }),
            )
            return
          }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve((xhr.status === 204 ? undefined : data) as T)
          return
        }
        reject(
          data !== null
            ? readError(data, xhr.status)
            : new ApiError(
                xhr.status,
                'error',
                fmt(translateOutsideReact('serverError'), {
                  status: xhr.status,
                }),
              ),
        )
      })().catch(reject)
    }
    xhr.send(formData)
  })
}
