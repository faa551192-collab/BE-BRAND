// API client — one responsibility: talk to FastAPI /api/v1.
// Session = httpOnly cookies. Writes carry CSRF double-submit token
// (from GET /auth/csrf body; cross-site cookie is invisible to JS).
// 401 -> one silent refresh + retry. 403 csrf_failed -> re-mint + retry once.
// Duplicate control: identical in-flight GETs share one request, CSRF
// minting and token refresh are single-flight — SPA screens mounting
// together never fire the same request twice.
export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1'
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown, public messageKey?: string) { super(message) }
}
const lang = (): 'ar' | 'en' => {
  try { return localStorage.getItem('bb-lang') === 'en' ? 'en' : 'ar' }
  catch { return 'ar' }
}
const T = {
  network: { ar: 'انقطع الاتصال أو ضعف — تحقق من الإنترنت وحاول مرة أخرى', en: 'Connection is slow or dropped — try again in a moment' },
  session: { ar: 'انتهت الجلسة — سجّل الدخول مرة أخرى', en: 'Your session ended — sign in again' },
  credentials: { ar: 'بيانات الدخول غير صحيحة — راجع الرقم وكلمة المرور', en: 'Incorrect sign-in details — check your phone and password' },
  forbidden: { ar: 'ليست لديك صلاحية لهذا الإجراء', en: 'You do not have permission for this action' },
  notFound: { ar: 'لم نجد المطلوب — ربما حُذف أو تغيّر مكانه', en: 'We could not find that — it may have been deleted or moved' },
  conflict: { ar: 'حدث تعارض مع بيانات موجودة — حدّث الصفحة وحاول مرة أخرى', en: 'This conflicts with existing data — refresh and try again' },
  rate: { ar: 'محاولات كثيرة في وقت قصير — انتظر لحظة وحاول مرة أخرى', en: 'Too many attempts — wait a moment and try again' },
  invalid: { ar: 'راجع البيانات المدخلة وحاول مرة أخرى', en: 'Check the entered data and try again' },
  server: { ar: 'حدث خطأ غير متوقع — حاول مرة أخرى', en: 'Something went wrong — please try again' },
  field: { ar: 'حقل', en: 'Field' },
  bad: { ar: 'غير صحيح', en: 'is invalid' },
} as const
let csrf: string | null = null
let csrfFlight: Promise<string | null> | null = null
function fetchCsrf(): Promise<string | null> {
  csrfFlight ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/auth/csrf`, { credentials: 'include' })
      const d = await r.json().catch(() => null)
      if (d && typeof d.csrf_token === 'string') csrf = d.csrf_token
    } catch { /* offline: real request surfaces it */ }
    return csrf
  })().finally(() => { csrfFlight = null })
  return csrfFlight
}
async function timed(input: string, init: RequestInit): Promise<Response> {
  const c = new AbortController(); let timedOut = false
  const t = setTimeout(() => { timedOut = true; c.abort() }, 20000)
  const outer = init.signal
  const onAbort = () => c.abort()
  if (outer?.aborted) c.abort(); else outer?.addEventListener('abort', onAbort, { once: true })
  try { return await fetch(input, { ...init, signal: c.signal }) }
  catch {
    if (outer?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (timedOut) throw new ApiError(0, 'timeout',
      lang() === 'ar' ? 'استغرق الطلب وقتًا طويلًا — حدّث الصفحة للتحقق قبل إعادة المحاولة'
        : 'The request took too long — refresh to check before retrying')
    throw new ApiError(0, 'network', T.network[lang()])
  } finally { clearTimeout(t); outer?.removeEventListener('abort', onAbort) }
}
/* ---- Error normalizer: localized, never raw Pydantic/FastAPI text.
   Handles {error:{code,message,details}}, FastAPI {detail:[…]} and
   {detail:"…"}. Raw details are dropped, not carried to the UI. ---- */
const FIELD: Record<string, { ar: string; en: string }> = Object.fromEntries(
  'year:السنة:Year|month:الشهر:Month|organization_id:المنظمة:Organization|group_id:المجموعة:Group|student_id:الطالب:Student|full_name:الاسم:Name|name:الاسم:Name|phone:رقم الهاتف:Phone number|password:كلمة المرور:Password|email:البريد الإلكتروني:Email|identifier:رقم الهاتف أو البريد:Phone or email|amount:المبلغ:Amount|amount_piasters:المبلغ:Amount|code:الكود:Code|grade_level:الصف:Grade|capacity:السعة:Capacity|monthly_fee_piasters:الرسوم الشهرية:Monthly fee|session_date:تاريخ الحصة:Session date|date:التاريخ:Date|title:العنوان:Title|role:الدور:Role|slug:رابط المنظمة:Organization link|reason:سبب الرفض:Rejection reason'.split('|').map(r => { const [k, ar, en] = r.split(':'); return [k, { ar, en }] }))
const RULES: [RegExp, { ar: string; en: string }][] = [
  [/field required|^missing$| missing /i, { ar: 'مطلوب', en: 'is required' }],
  [/string_too_short|at least \d+ character|too short/i, { ar: 'قصير جدًا', en: 'is too short' }],
  [/string_too_long|at most \d+ character|too long/i, { ar: 'طويل جدًا', en: 'is too long' }],
  [/greater than or equal|greater_than_equal/i, { ar: 'أصغر من الحد المسموح', en: 'is below the allowed minimum' }],
  [/less than or equal|less_than_equal/i, { ar: 'أكبر من الحد المسموح', en: 'is above the allowed maximum' }],
  [/pattern|match|format|valid email|valid.*address/i, { ar: 'صيغته غير صحيحة', en: 'has an invalid format' }],
  [/enum|one of|permitted|allowed value/i, { ar: 'قيمته غير مسموحة', en: 'is not an allowed value' }],
  [/int_parsing|float_parsing|valid integer|valid number/i, { ar: 'لازم يكون رقمًا', en: 'must be a number' }],
  [/bool_parsing|valid boolean/i, { ar: 'قيمته غير صحيحة', en: 'is invalid' }],
  [/date|datetime/i, { ar: 'تاريخه غير صحيح', en: 'has an invalid date' }],
  [/already exists|unique|duplicate/i, { ar: 'موجود بالفعل', en: 'already exists' }],
]
const RAW_LEAK = /input should|field required|validation|pydantic|value error|type=|loc=|msg=|ctx=|traceback|sqlalchemy|integrityerror|[a-z]+_[a-z]+|\b(body|query|path)\b/i
type Issue = { loc?: unknown[]; msg?: string; type?: string; field?: string; code?: string }
function issuesText(issues: unknown, l: 'ar' | 'en'): string | null {
  if (!Array.isArray(issues) || !issues.length) return null
  const parts = issues.map((d: Issue) => {
    // Normalized backend details {field, code} (Fix Round 3) and the
    // legacy raw shape {loc, type, msg} are both understood.
    const f = typeof d?.field === 'string' && d.field ? d.field
      : Array.isArray(d?.loc)
        ? [...d.loc].reverse().find(s => typeof s === 'string' && !['body', 'query', 'path'].includes(s)) as string | undefined
        : undefined
    const label = (f && FIELD[f]?.[l]) || T.field[l]
    const probe = `${d?.code ?? ''} ${d?.type ?? ''} ${d?.msg ?? ''}`
    const rule = RULES.find(([re]) => re.test(probe))?.[1][l] ?? T.bad[l]
    return `${label}: ${rule}`
  })
  return [...new Set(parts)].slice(0, 3).join(l === 'ar' ? '؛ ' : '; ')
}
export function normalizeError(body: unknown, status: number): ApiError {
  const l = lang()
  const b = (body ?? {}) as { error?: { code?: string; message?: string; message_key?: string; details?: unknown }; detail?: unknown }
  const mk = b.error?.message_key
  const code = b.error?.code ?? (status === 422 ? 'validation_error' : 'error')
  const fromIssues = issuesText(b.error?.details, l) ?? issuesText(b.detail, l)
  if (fromIssues) return new ApiError(status, code, fromIssues, undefined, mk)
  if (/invalid_credentials|wrong_password|bad_credentials/.test(code))
    return new ApiError(status, code, T.credentials[l], undefined, mk)
  // Backend login 401 is code 'unauthorized' with this message; it is
  // a credentials failure, not an ended session (Wave 2A e2e catch).
  const rawMsg = typeof b.error?.message === 'string' ? b.error.message : ''
  if (status === 401 && /invalid (phone number or )?password|invalid credentials/i.test(rawMsg))
    return new ApiError(status, 'invalid_credentials', T.credentials[l], undefined, mk)
  if (status === 401) return new ApiError(status, code === 'error' ? 'unauthorized' : code, T.session[l], undefined, mk)
  if (status === 403) return new ApiError(status, code === 'error' ? 'forbidden' : code, T.forbidden[l], undefined, mk)
  if (status === 404) return new ApiError(status, code === 'error' ? 'not_found' : code, T.notFound[l], undefined, mk)
  if (status === 409) return new ApiError(status, code, T.conflict[l], undefined, mk)
  if (status === 422 || status === 400) return new ApiError(status, code, T.invalid[l], undefined, mk)
  if (status === 429) return new ApiError(status, code, T.rate[l], undefined, mk)
  const msg = typeof b.error?.message === 'string' ? b.error.message
    : typeof b.detail === 'string' ? b.detail : ''
  // A backend sentence passes only in the UI language and only when it
  // carries no validation/code leak; anything else becomes generic.
  const arabic = /[\u0600-\u06FF]/.test(msg)
  if (msg && !RAW_LEAK.test(msg) && ((l === 'ar' && arabic) || (l === 'en' && !arabic)))
    return new ApiError(status, code, msg, undefined, mk)
  return new ApiError(status, code, T.server[l], undefined, mk)
}
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
export interface Opts {
  method?: string; body?: unknown; formData?: FormData
  headers?: Record<string, string>; signal?: AbortSignal
  /** false = caller owns cancellation (search): fetch really aborts. */
  dedupe?: boolean; _r?: boolean; _c?: boolean
}
/** Owner finance summary always carries the current year/month unless
 *  the caller pinned a period — the endpoint 422s without them. */
export function withFinancePeriod(path: string): string {
  if (!path.startsWith('/finance/monthly-summary')) return path
  const [base, query = ''] = path.split('?')
  const p = new URLSearchParams(query); const now = new Date()
  if (!p.has('year')) p.set('year', String(now.getFullYear()))
  if (!p.has('month')) p.set('month', String(now.getMonth() + 1))
  return `${base}?${p.toString()}`
}
let refreshFlight: Promise<boolean> | null = null
function refreshOnce(): Promise<boolean> {
  refreshFlight ??= (async () => {
    const h: Record<string, string> = {}; if (csrf) h['X-CSRF-Token'] = csrf
    const rr = await timed(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: h }).catch(() => null)
    return !!rr?.ok
  })().finally(() => { refreshFlight = null })
  return refreshFlight
}
async function request<T>(path: string, o: Opts): Promise<T> {
  const method = o.method ?? 'GET'
  const headers: Record<string, string> = { ...(o.headers ?? {}) }
  if (WRITE.has(method)) { const t = csrf ?? await fetchCsrf(); if (t) headers['X-CSRF-Token'] = t }
  let body: BodyInit | undefined
  if (o.formData) body = o.formData
  else if (o.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.body) }
  const res = await timed(`${API_URL}${path}`, { method, headers, body, credentials: 'include', signal: o.signal })
  if (res.status === 401 && !o._r && !path.startsWith('/auth/login')) {
    if (await refreshOnce()) return request<T>(path, { ...o, _r: true })
    throw new ApiError(401, 'unauthorized', T.session[lang()])
  }
  if (res.status === 403 && WRITE.has(method) && !o._c) {
    const data = await res.clone().json().catch(() => null)
    if (data?.error?.code === 'csrf_failed' && await fetchCsrf()) return request<T>(path, { ...o, _c: true })
    throw normalizeError(data, 403)
  }
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) { const d = await res.json(); if (!res.ok) throw normalizeError(d, res.status); return d as T }
  if (!res.ok) throw new ApiError(res.status, 'error', T.server[lang()])
  return (await res.text()) as T
}
const inflight = new Map<string, Promise<unknown>>()
export function api<T>(path: string, o: Opts = {}): Promise<T> {
  const method = o.method ?? 'GET'
  const full = method === 'GET' ? withFinancePeriod(path) : path
  // Only plain GETs dedupe; a caller signal aborts its own wait, never
  // the shared request other screens are awaiting.
  if (method !== 'GET' || o.body !== undefined || o.formData || o.dedupe === false)
    return request<T>(full, o)
  let shared = inflight.get(full) as Promise<T> | undefined
  if (!shared) {
    shared = request<T>(full, { ...o, signal: undefined })
    inflight.set(full, shared)
    void shared.catch(() => {}).finally(() => { if (inflight.get(full) === shared) inflight.delete(full) })
  }
  if (!o.signal) return shared
  if (o.signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return Promise.race([shared, new Promise<never>((_, reject) =>
    o.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))])
}
export function qs(p: Record<string, string | number | boolean | null | undefined>): string {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined && v !== '') s.set(k, String(v))
  const out = s.toString(); return out ? `?${out}` : ''
}
export const loginApi = (identifier: string, password: string) =>
  api<{ status: string; challenge_token?: string }>('/auth/login', { method: 'POST', body: { identifier, email: identifier, password } })
