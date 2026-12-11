/** Phase 23A smart-features API + continue-where-you-left-off + push. */
import { api, qs } from './api'

export interface CalendarEvent {
  type: 'session' | 'exam' | 'homework' | 'fee'
  date: string
  title: string
  group_id?: string | null
  start_time?: string | null
  amount_piasters?: number
  id?: string
}
export interface TodayDigest {
  date: string
  items: { kind: string; title?: string; time?: string | null; count?: number }[]
  counts: { sessions: number; exams: number; homework_due: number; ungraded: number; fees_due: number }
}
export interface SupportTicket {
  id: string; subject: string; message: string | null; reply: string | null
  status: string; created_at: string
}
export interface VoiceFeedback {
  id: string; mime_type: string; size_bytes: number; created_at: string
}

export const fetchCalendar = (orgId: string, year: number, month: number) =>
  api<{ year: number; month: number; events: CalendarEvent[] }>(
    `/smart/calendar${qs({ organization_id: orgId, year, month })}`)
export const fetchTodayDigest = (orgId: string) =>
  api<TodayDigest>(`/smart/today${qs({ organization_id: orgId })}`)
export const fetchPushStatus = (orgId: string) =>
  api<{ enabled: boolean; public_key: string | null }>(
    `/smart/push/status${qs({ organization_id: orgId })}`)
export const listMyTickets = (orgId: string) =>
  api<SupportTicket[]>(`/smart/support${qs({ organization_id: orgId })}`)
export const createTicket = (orgId: string, subject: string, message: string) =>
  api<SupportTicket>(`/smart/support${qs({ organization_id: orgId })}`,
    { method: 'POST', body: { subject, message } })
export const listVoiceFeedback = (orgId: string, homeworkSubmissionId: string) =>
  api<VoiceFeedback[]>(`/smart/voice-feedback${qs({ organization_id: orgId, homework_submission_id: homeworkSubmissionId })}`)
export function uploadVoiceFeedback(orgId: string, homeworkSubmissionId: string, blob: Blob) {
  const form = new FormData()
  form.append('file', blob, 'voice.webm')
  return api<VoiceFeedback>(
    `/smart/voice-feedback${qs({ organization_id: orgId, homework_submission_id: homeworkSubmissionId })}`,
    { method: 'POST', formData: form })
}
export const voiceAudioUrl = (orgId: string, voiceId: string) =>
  `/smart/voice-feedback/${voiceId}/audio${qs({ organization_id: orgId })}`

// --- Continue where you left off -------------------------------------
const ROUTE_KEY = 'be-brand-last-route'
/** Allowlist: only known in-app sections, never login/public/external. */
export const ALLOWED_ROUTES = [
  '/', '/teacher', '/students', '/groups', '/attendance', '/exams',
  '/revision', '/homework', '/lessons', '/finance', '/notifications',
  '/reports', '/calendar', '/subscription', '/organizations', '/platform',
]
export function isAllowedRoute(path: string): boolean {
  return ALLOWED_ROUTES.includes(path)
}
export function saveLastRoute(userId: string, path: string): void {
  if (!isAllowedRoute(path)) return
  try { localStorage.setItem(`${ROUTE_KEY}:${userId}`, path); localStorage.setItem(`${ROUTE_KEY}:last-user`, userId) } catch { /* private mode */ }
}
export function loadLastRoute(userId: string): string | null {
  try {
    const saved = localStorage.getItem(`${ROUTE_KEY}:${userId}`)
    return saved && isAllowedRoute(saved) ? saved : null
  } catch { return null }
}

// --- Web Push ----------------------------------------------------------
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator
    && 'PushManager' in window && 'Notification' in window
}
/** Returns 'enabled' | 'off' (server has no VAPID keys) | 'unsupported' | 'denied'. */
export async function enablePush(orgId: string): Promise<string> {
  if (!pushSupported()) return 'unsupported'
  const status = await fetchPushStatus(orgId)
  if (!status.enabled || !status.public_key) return 'off'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  const registration = await navigator.serviceWorker.ready
  const sub = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(status.public_key) as BufferSource,
  })
  const json = sub.toJSON()
  await api(`/smart/push/subscribe${qs({ organization_id: orgId })}`, {
    method: 'POST',
    body: { endpoint: sub.endpoint, p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
  })
  return 'enabled'
}

/** Last route of the most recent user on this device (login restore). */
export function loadLastRouteForDevice(): string | null {
  try {
    const uid = localStorage.getItem(`${ROUTE_KEY}:last-user`)
    return uid ? loadLastRoute(uid) : null
  } catch { return null }
}
