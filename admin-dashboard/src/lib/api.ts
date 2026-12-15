// API client — one responsibility: talk to FastAPI /api/v1.
// Session = httpOnly cookies. Writes carry CSRF double-submit token
// (from GET /auth/csrf body; cross-site cookie is invisible to JS).
// 401 -> one silent refresh + retry. 403 csrf_failed -> re-mint + retry once.
export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1'
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message) }
}
let csrf: string | null = null
async function fetchCsrf(): Promise<string | null> {
  try {
    const r = await fetch(`${API_URL}/auth/csrf`, { credentials: 'include' })
    const d = await r.json().catch(() => null)
    if (d && typeof d.csrf_token === 'string') { csrf = d.csrf_token; return csrf }
  } catch { /* offline: real request surfaces it */ }
  return csrf
}
async function timed(input: string, init: RequestInit): Promise<Response> {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 20000)
  try { return await fetch(input, { ...init, signal: c.signal }) }
  catch { throw new ApiError(0, 'network', 'الاتصال بطيء أو انقطع — حاول تاني بعد لحظة') }
  finally { clearTimeout(t) }
}
function readError(body: unknown, status: number): ApiError {
  const e = (body as { error?: { code?: string; message?: string; details?: unknown } })?.error
  if (e?.message) {
    let msg = e.message
    if (msg === 'Validation failed.' && Array.isArray(e.details)) {
      const parts = e.details.map((d: { loc?: unknown[]; msg?: string }) => {
        const f = Array.isArray(d.loc) ? [...d.loc].reverse().find(s => typeof s === 'string' && !['body','query','path'].includes(s)) : ''
        return f ? `${f}: ${d.msg}` : d.msg
      }).filter(Boolean)
      if (parts.length) msg = parts.join('; ')
    }
    return new ApiError(status, e.code ?? 'error', msg, e.details)
  }
  return new ApiError(status, 'error', `خطأ من السيرفر (${status})`)
}
const WRITE = new Set(['POST','PUT','PATCH','DELETE'])
export interface Opts { method?: string; body?: unknown; formData?: FormData; headers?: Record<string,string>; _r?: boolean; _c?: boolean }
export async function api<T>(path: string, o: Opts = {}): Promise<T> {
  const method = o.method ?? 'GET'
  const headers: Record<string,string> = { ...(o.headers ?? {}) }
  if (WRITE.has(method)) { const t = csrf ?? await fetchCsrf(); if (t) headers['X-CSRF-Token'] = t }
  let body: BodyInit | undefined
  if (o.formData) body = o.formData
  else if (o.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.body) }
  const res = await timed(`${API_URL}${path}`, { method, headers, body, credentials: 'include' })
  if (res.status === 401 && !o._r) {
    const h: Record<string,string> = {}; if (csrf) h['X-CSRF-Token'] = csrf
    const rr = await timed(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: h }).catch(() => null)
    if (rr?.ok) return api<T>(path, { ...o, _r: true })
    throw new ApiError(401, 'unauthorized', 'انتهت الجلسة — سجل دخول تاني')
  }
  if (res.status === 403 && WRITE.has(method) && !o._c) {
    const data = await res.clone().json().catch(() => null)
    if (data?.error?.code === 'csrf_failed' && await fetchCsrf()) return api<T>(path, { ...o, _c: true })
    throw readError(data, 403)
  }
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) { const d = await res.json(); if (!res.ok) throw readError(d, res.status); return d as T }
  if (!res.ok) throw new ApiError(res.status, 'error', `خطأ من السيرفر (${res.status})`)
  return (await res.text()) as T
}
export function qs(p: Record<string, string|number|boolean|null|undefined>): string {
  const s = new URLSearchParams()
  for (const [k,v] of Object.entries(p)) if (v !== null && v !== undefined && v !== '') s.set(k, String(v))
  const out = s.toString(); return out ? `?${out}` : ''
}
export const loginApi = (identifier: string, password: string) =>
  api<{ status: string; challenge_token?: string }>('/auth/login', { method: 'POST', body: { identifier, email: identifier, password } })
