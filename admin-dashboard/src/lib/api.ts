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
//   (double-submit cookie: the readable `be-brand-csrf` cookie value
//   echoed back in the `X-CSRF-Token` header). Reads need none.
// - A 401 triggers one silent refresh (POST /auth/refresh, cookie +
//   CSRF header) and a single retry. The client never sees a token.

import { fmt, translateOutsideReact } from './i18n'

export const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1'

const CSRF_COOKIE = 'be-brand-csrf'

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function readError(body: unknown, status: number): ApiError {
  if (body && typeof body === 'object' && 'error' in body) {
    const err = (body as { error: { code?: string; message?: string } }).error
    return new ApiError(status, err.code ?? 'error', err.message ?? translateOutsideReact('unknownError'))
  }
  return new ApiError(status, 'error', fmt(translateOutsideReact('serverError'), { status }))
}

/** Read the CSRF token from its (readable, non-httpOnly) cookie. */
export function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  for (const part of document.cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === CSRF_COOKIE) return decodeURIComponent(rest.join('='))
  }
  return null
}

/** Mint a CSRF cookie when the browser has none (e.g. after the user
 *  cleared cookies mid-session): GET /auth/csrf sets it. Never throws —
 *  callers proceed without a header and the server answers 403. */
async function ensureCsrfToken(): Promise<string | null> {
  const existing = getCsrfToken()
  if (existing) return existing
  try {
    await fetch(`${API_URL}/auth/csrf`, { credentials: 'include' })
  } catch {
    // Offline / unreachable: the real request below surfaces the error.
  }
  return getCsrfToken()
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

async function refreshSession(): Promise<boolean> {
  const attempt = async (csrf: string | null) => {
    const headers: Record<string, string> = {}
    if (csrf) headers['X-CSRF-Token'] = csrf
    return fetch(`${API_URL}/auth/refresh`, {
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
    const csrf = await ensureCsrfToken()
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

  const res = await fetch(`${API_URL}${path}`, {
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

/** Login against the real backend. The session arrives as httpOnly
 *  cookies — nothing is stored in localStorage, and the response
 *  carries no token to store. */
export async function login(
  email: string,
  password: string,
): Promise<{ expires_in: number }> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw readError(data, res.status)
  return data as { expires_in: number }
}

export async function logout(): Promise<void> {
  const csrf = await ensureCsrfToken()
  const headers: Record<string, string> = {}
  if (csrf) headers['X-CSRF-Token'] = csrf
  try {
    await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers,
    })
  } finally {
    // The server clears the cookies; there is no local token state
    // left to clean up (the selected-org preference lives in
    // auth.tsx and is cleared there).
  }
}

/** Generate a fresh idempotency key for a payment submission. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
