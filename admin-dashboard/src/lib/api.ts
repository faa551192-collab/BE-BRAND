// Real API client for the BE BRAND backend (FastAPI, /api/v1).
// No mock data: every call hits the backend. Errors use the backend envelope
// {"error": {"code", "message"}}.

import type { TokenPair } from './types'

export const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1'

const ACCESS_KEY = 'be-brand-access-token'
const REFRESH_KEY = 'be-brand-refresh-token'

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY)
}

export function saveTokens(tokens: TokenPair): void {
  localStorage.setItem(ACCESS_KEY, tokens.access_token)
  localStorage.setItem(REFRESH_KEY, tokens.refresh_token)
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
}

function readError(body: unknown, status: number): ApiError {
  if (body && typeof body === 'object' && 'error' in body) {
    const err = (body as { error: { code?: string; message?: string } }).error
    return new ApiError(status, err.code ?? 'error', err.message ?? 'خطأ غير معروف')
  }
  return new ApiError(status, 'error', `خطأ من الخادم (${status})`)
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = getRefreshToken()
  if (!refresh) return null
  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refresh }),
  })
  if (!res.ok) {
    clearTokens()
    return null
  }
  const tokens = (await res.json()) as TokenPair
  saveTokens(tokens)
  return tokens.access_token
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
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  const token = getAccessToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  let body: BodyInit | undefined
  if (options.formData) {
    body = options.formData
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }

  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  })

  if (res.status === 401 && !options._retried) {
    const fresh = await refreshAccessToken()
    if (fresh) return api<T>(path, { ...options, _retried: true })
    throw new ApiError(401, 'unauthorized', 'انتهت الجلسة — سجّل الدخول من جديد')
  }

  if (res.status === 204) return undefined as T

  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const data: unknown = await res.json()
    if (!res.ok) throw readError(data, res.status)
    return data as T
  }

  if (!res.ok) throw new ApiError(res.status, 'error', `خطأ من الخادم (${res.status})`)
  return (await res.text()) as T
}

/** Build a query string, skipping null/undefined/empty values. */
export function qs(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const out = search.toString()
  return out ? `?${out}` : ''
}

/** Login against the real backend. Returns the token pair. */
export async function login(email: string, password: string): Promise<TokenPair> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw readError(data, res.status)
  const tokens = data as TokenPair
  saveTokens(tokens)
  return tokens
}

export async function logout(): Promise<void> {
  const refresh = getRefreshToken()
  try {
    if (refresh) {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      })
    }
  } finally {
    clearTokens()
  }
}

/** Generate a fresh idempotency key for a payment submission. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
