// Per-teacher WhatsApp connection (owner decision: messages must come
// from EACH teacher's own number, never a shared platform number).
//
// Backend contract (backend/app/routers/whatsapp.py +
// backend/app/whatsapp_config.py, base /api/v1):
//   GET  /organizations/{id}/whatsapp
//        -> WhatsAppSettings (config_view; token NEVER returned,
//           only has_access_token; embedded_signup carries the
//           public app_id/config_id for the Meta JS SDK)
//   POST /organizations/{id}/whatsapp/connect/manual
//        body { phone_number_id, access_token,
//               waba_id?, display_number? } -> WhatsAppSettings
//        (status lands 'pending' until test-status verifies;
//         access_token is REQUIRED on every manual connect —
//         there is no "keep the saved token" mode)
//   POST /organizations/{id}/whatsapp/connect/embedded-signup
//        body { code, waba_id, phone_number_id, display_number? }
//        -> WhatsAppSettings (+ note); 501 when the platform Meta
//           app credentials are not configured
//   POST /organizations/{id}/whatsapp/test-status
//        -> WhatsAppSettings (verifies with Meta: 'connected', or
//           'error' with last_error; refreshes template status)
//   POST /organizations/{id}/whatsapp/disconnect
//        -> WhatsAppSettings (credentials wiped, 'disconnected')
//   GET  /organizations/{id}/whatsapp/addon
//        -> WhatsAppAddonView (manual wa.me included FREE;
//           automation is the optional PAID add-on, active only
//           after a platform admin confirms the Vodafone Cash /
//           InstaPay claim on its invoice)
//   POST /organizations/{id}/whatsapp/addon/purchase
//        -> WhatsAppAddonView + invoice (creates/reuses the open
//           add-on invoice; pay it via the subscription-invoice
//           claim endpoints — submission alone never activates)
//   GET  /organizations/{id}/whatsapp/templates
//        -> WhatsAppTemplatesView (per-WABA approval status)
//
// The access token is WRITE-ONLY: nothing here stores or logs it.

import { api } from './api'

export type WhatsAppConnectionStatus =
  | 'disconnected'
  | 'pending'
  | 'connected'
  | 'error'

export interface WhatsAppTemplate {
  name: string
  category: string
  language: string
  /** Per-WABA approval as last read from Meta: 'approved',
   *  'pending', 'rejected', 'not_found', 'unknown' (not checked
   *  yet), or another Meta status string. */
  status: string
  /** Exact submission text for the teacher's own WhatsApp Manager
   *  (approval is per-WABA; they create it there themselves). */
  body: string
  params: string[]
  examples: string[]
  description: string
}

export interface WhatsAppEmbeddedSignupInfo {
  /** True only when the platform Meta app credentials are set
   *  server-side; app_id/config_id are public SDK identifiers. */
  available: boolean
  app_id: string | null
  config_id: string | null
}

export interface WhatsAppSettings {
  organization_id: string | null
  status: WhatsAppConnectionStatus
  connected: boolean
  connection_method: 'manual' | 'embedded_signup' | null
  phone_number_id: string | null
  waba_id: string | null
  /** The teacher's own number as parents see it, e.g. +201155795190. */
  display_number: string | null
  /** True when a token is saved server-side. The token itself is
   *  never sent back to the browser. */
  has_access_token: boolean
  token_expires_at: string | null
  /** True when the stored token already expired — sending is
   *  refused server-side until the teacher reconnects. */
  token_expired: boolean
  connected_at: string | null
  last_verified_at: string | null
  /** Why the last verification/exchange failed (status 'error'). */
  last_error: string | null
  templates: WhatsAppTemplate[]
  templates_checked_at: string | null
  manual_fallback_available: boolean
  /** Manual wa.me included free (always true from the backend). */
  manual_included: boolean
  automation_addon: WhatsAppAutomationAddon
  embedded_signup: WhatsAppEmbeddedSignupInfo
  /** Present on the embedded-signup connect response only. */
  note: string | null
}

export type WhatsAppAddonStatus =
  | 'active'
  | 'pending_confirmation'
  | 'expired'
  | 'inactive'

export interface WhatsAppAutomationAddon {
  addon_key: string
  active: boolean
  status: WhatsAppAddonStatus
  current_period_start: string | null
  current_period_end: string | null
  /** Null until the owner prices the add-on (never invented). */
  price_piasters: number | null
  price_configured: boolean
  period_days: number
  currency: string
  open_invoice_id: string | null
  open_invoice_number: string | null
  claim_status: string | null
  claim_method: string | null
  claim_rejection_reason: string | null
  /** Included plan balance; usable only while the add-on is active. */
  included_messages?: number | null
  used_messages?: number
  remaining_messages?: number | null
  included_requires_activation?: boolean
}

export interface WhatsAppAddonView {
  organization_id: string | null
  /** Manual wa.me: included free for every org, always. */
  manual_included: boolean
  automation: WhatsAppAutomationAddon
}

const ADDON_INACTIVE: WhatsAppAutomationAddon = {
  addon_key: 'whatsapp_automation',
  active: false,
  status: 'inactive',
  current_period_start: null,
  current_period_end: null,
  price_piasters: null,
  price_configured: false,
  period_days: 30,
  currency: 'EGP',
  open_invoice_id: null,
  open_invoice_number: null,
  claim_status: null,
  claim_method: null,
  claim_rejection_reason: null,
}

export function normalizeWhatsAppAddon(
  raw: Partial<WhatsAppAutomationAddon> | null | undefined,
): WhatsAppAutomationAddon {
  if (!raw || typeof raw !== 'object') return { ...ADDON_INACTIVE }
  const status: WhatsAppAddonStatus =
    raw.status === 'active' ||
    raw.status === 'pending_confirmation' ||
    raw.status === 'expired'
      ? raw.status
      : 'inactive'
  return {
    addon_key: asString(raw.addon_key) ?? 'whatsapp_automation',
    // Active is the backend's derived truth; a status string alone
    // never renders as active.
    active: raw.active === true && status === 'active',
    status,
    current_period_start: asString(raw.current_period_start),
    current_period_end: asString(raw.current_period_end),
    price_piasters:
      typeof raw.price_piasters === 'number' && raw.price_piasters > 0
        ? raw.price_piasters
        : null,
    price_configured:
      raw.price_configured === true &&
      typeof raw.price_piasters === 'number' &&
      raw.price_piasters > 0,
    period_days:
      typeof raw.period_days === 'number' && raw.period_days > 0
        ? raw.period_days
        : 30,
    currency: asString(raw.currency) ?? 'EGP',
    open_invoice_id: asString(raw.open_invoice_id),
    open_invoice_number: asString(raw.open_invoice_number),
    claim_status: asString(raw.claim_status),
    claim_method: asString(raw.claim_method),
    claim_rejection_reason: asString(raw.claim_rejection_reason),
  }
}

export interface WhatsAppTemplatesView {
  organization_id: string | null
  status: WhatsAppConnectionStatus
  templates: WhatsAppTemplate[]
  templates_checked_at: string | null
}

export interface WhatsAppManualConfig {
  phone_number_id: string
  /** Required on EVERY manual connect (backend contract). */
  access_token: string
  waba_id?: string | null
  display_number?: string | null
}

const DISCONNECTED: WhatsAppSettings = {
  organization_id: null,
  status: 'disconnected',
  connected: false,
  connection_method: null,
  phone_number_id: null,
  waba_id: null,
  display_number: null,
  has_access_token: false,
  token_expires_at: null,
  token_expired: false,
  connected_at: null,
  last_verified_at: null,
  last_error: null,
  templates: [],
  templates_checked_at: null,
  manual_fallback_available: true,
  manual_included: true,
  automation_addon: { ...ADDON_INACTIVE },
  embedded_signup: { available: false, app_id: null, config_id: null },
  note: null,
}

function asStatus(value: unknown): WhatsAppConnectionStatus {
  return value === 'connected' || value === 'pending' || value === 'error'
    ? value
    : 'disconnected'
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function normalizeTemplates(raw: unknown): WhatsAppTemplate[] {
  if (!Array.isArray(raw)) return []
  const out: WhatsAppTemplate[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const t = entry as Partial<WhatsAppTemplate>
    if (typeof t.name !== 'string' || !t.name) continue
    out.push({
      name: t.name,
      category: asString(t.category) ?? '',
      language: asString(t.language) ?? '',
      status: asString(t.status) ?? 'unknown',
      body: asString(t.body) ?? '',
      params: Array.isArray(t.params)
        ? t.params.filter((v): v is string => typeof v === 'string')
        : [],
      examples: Array.isArray(t.examples)
        ? t.examples.filter((v): v is string => typeof v === 'string')
        : [],
      description: asString(t.description) ?? '',
    })
  }
  return out
}

function normalizeEmbeddedSignup(
  raw: unknown,
): WhatsAppEmbeddedSignupInfo {
  if (!raw || typeof raw !== 'object')
    return { available: false, app_id: null, config_id: null }
  const info = raw as Partial<WhatsAppEmbeddedSignupInfo>
  return {
    available: info.available === true,
    app_id: asString(info.app_id),
    config_id: asString(info.config_id),
  }
}

/** Fill defaults for missing optional fields so the UI never renders
 *  `undefined` as a status. Field names are the backend's verbatim. */
export function normalizeWhatsAppSettings(
  raw: Partial<WhatsAppSettings> | null | undefined,
): WhatsAppSettings {
  if (!raw) return { ...DISCONNECTED, templates: [] }
  const status = asStatus(raw.status)
  return {
    organization_id: asString(raw.organization_id),
    status,
    connected: status === 'connected',
    connection_method:
      raw.connection_method === 'embedded_signup' ||
      raw.connection_method === 'manual'
        ? raw.connection_method
        : null,
    phone_number_id: asString(raw.phone_number_id),
    waba_id: asString(raw.waba_id),
    display_number: asString(raw.display_number),
    has_access_token: raw.has_access_token === true,
    token_expires_at: asString(raw.token_expires_at),
    token_expired: raw.token_expired === true,
    connected_at: asString(raw.connected_at),
    last_verified_at: asString(raw.last_verified_at),
    last_error: asString(raw.last_error),
    templates: normalizeTemplates(raw.templates),
    templates_checked_at: asString(raw.templates_checked_at),
    manual_fallback_available: raw.manual_fallback_available !== false,
    manual_included: raw.manual_included !== false,
    automation_addon: normalizeWhatsAppAddon(raw.automation_addon),
    embedded_signup: normalizeEmbeddedSignup(raw.embedded_signup),
    note: asString(raw.note),
  }
}

const base = (orgId: string) => `/organizations/${orgId}/whatsapp`

export async function getWhatsAppSettings(
  orgId: string,
): Promise<WhatsAppSettings> {
  return normalizeWhatsAppSettings(
    await api<Partial<WhatsAppSettings>>(base(orgId)),
  )
}

export async function connectWhatsAppManual(
  orgId: string,
  config: WhatsAppManualConfig,
): Promise<WhatsAppSettings> {
  const body: Record<string, string> = {
    phone_number_id: config.phone_number_id,
    access_token: config.access_token,
  }
  // Optional on the backend: omit empties instead of sending ''.
  if (config.waba_id) body.waba_id = config.waba_id
  if (config.display_number) body.display_number = config.display_number
  return normalizeWhatsAppSettings(
    await api<Partial<WhatsAppSettings>>(`${base(orgId)}/connect/manual`, {
      method: 'POST',
      body,
    }),
  )
}

export async function disconnectWhatsApp(
  orgId: string,
): Promise<WhatsAppSettings> {
  return normalizeWhatsAppSettings(
    await api<Partial<WhatsAppSettings>>(`${base(orgId)}/disconnect`, {
      method: 'POST',
    }),
  )
}

/** Verify the stored connection with Meta (backend POST test-status).
 *  Returns the full refreshed view: 'connected', or 'error' with
 *  last_error, plus per-WABA template status. */
export async function testWhatsAppStatus(
  orgId: string,
): Promise<WhatsAppSettings> {
  return normalizeWhatsAppSettings(
    await api<Partial<WhatsAppSettings>>(`${base(orgId)}/test-status`, {
      method: 'POST',
    }),
  )
}

export async function getWhatsAppTemplates(
  orgId: string,
): Promise<WhatsAppTemplatesView> {
  const raw = await api<Partial<WhatsAppTemplatesView>>(
    `${base(orgId)}/templates`,
  )
  return {
    organization_id: asString(raw?.organization_id),
    status: asStatus(raw?.status),
    templates: normalizeTemplates(raw?.templates),
    templates_checked_at: asString(raw?.templates_checked_at),
  }
}

export async function getWhatsAppAddon(
  orgId: string,
): Promise<WhatsAppAddonView> {
  const raw = await api<Partial<WhatsAppAddonView>>(
    `${base(orgId)}/addon`,
  )
  return {
    organization_id: asString(raw?.organization_id),
    manual_included: raw?.manual_included !== false,
    automation: normalizeWhatsAppAddon(raw?.automation),
  }
}

export interface WhatsAppAddonPurchase extends WhatsAppAddonView {
  invoice: { id: string; invoice_number: string | null } | null
  created: boolean
}

/** Start/resume buying automation. The returned invoice is paid
 *  by Vodafone Cash / InstaPay claim (subscription invoices);
 *  automation activates only after platform-admin confirmation. */
export async function purchaseWhatsAppAddon(
  orgId: string,
): Promise<WhatsAppAddonPurchase> {
  const raw = await api<
    Partial<WhatsAppAddonView> & {
      invoice?: { id?: unknown; invoice_number?: unknown } | null
      created?: unknown
    }
  >(`${base(orgId)}/addon/purchase`, { method: 'POST' })
  return {
    organization_id: asString(raw?.organization_id),
    manual_included: raw?.manual_included !== false,
    automation: normalizeWhatsAppAddon(raw?.automation),
    invoice:
      raw?.invoice && typeof raw.invoice.id === 'string'
        ? {
            id: raw.invoice.id,
            invoice_number: asString(raw.invoice.invoice_number),
          }
        : null,
    created: raw?.created === true,
  }
}

export interface EmbeddedSignupResult {
  code: string
  phone_number_id?: string
  waba_id?: string
}

/** What the backend requires: code AND both ids (display optional). */
export interface EmbeddedSignupSubmission {
  code: string
  waba_id: string
  phone_number_id: string
  display_number?: string
}

export async function submitEmbeddedSignup(
  orgId: string,
  submission: EmbeddedSignupSubmission,
): Promise<WhatsAppSettings> {
  return normalizeWhatsAppSettings(
    await api<Partial<WhatsAppSettings>>(
      `${base(orgId)}/connect/embedded-signup`,
      { method: 'POST', body: submission },
    ),
  )
}

// ---------------------------------------------------------------------
// Meta Embedded Signup (Facebook JS SDK)
// ---------------------------------------------------------------------

export interface EmbeddedSignupConfig {
  appId: string
  configId: string
}

/**
 * Embedded Signup availability + public SDK identifiers come from
 * the backend view (`embedded_signup` in GET .../whatsapp), NOT
 * build-time env: the server only reports available=true when its
 * Meta app credentials are configured, and app_id/config_id are
 * the public identifiers for the JS SDK. Returns null when
 * unavailable or either id is missing — the UI then shows the
 * button honestly disabled instead of opening a broken popup.
 */
export function embeddedSignupConfig(
  info: WhatsAppEmbeddedSignupInfo | null | undefined,
): EmbeddedSignupConfig | null {
  if (!info?.available) return null
  const appId = info.app_id?.trim()
  const configId = info.config_id?.trim()
  if (!appId || !configId) return null
  return { appId, configId }
}

interface FacebookLoginResponse {
  authResponse?: { code?: string } | null
  status?: string
}

interface FacebookSdk {
  init: (options: Record<string, unknown>) => void
  login: (
    callback: (response: FacebookLoginResponse) => void,
    options: Record<string, unknown>,
  ) => void
}

declare global {
  interface Window {
    FB?: FacebookSdk
    fbAsyncInit?: () => void
  }
}

let sdkPromise: Promise<FacebookSdk> | null = null

function loadFacebookSdk(appId: string): Promise<FacebookSdk> {
  if (typeof window !== 'undefined' && window.FB) {
    return Promise.resolve(window.FB)
  }
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise<FacebookSdk>((resolve, reject) => {
    window.fbAsyncInit = () => {
      if (!window.FB) {
        reject(new Error('facebook_sdk_unavailable'))
        return
      }
      window.FB.init({ appId, cookie: true, xfbml: false, version: 'v21.0' })
      resolve(window.FB)
    }
    const script = document.createElement('script')
    script.src = 'https://connect.facebook.net/en_US/sdk.js'
    script.async = true
    script.defer = true
    script.crossOrigin = 'anonymous'
    script.onerror = () => {
      sdkPromise = null
      reject(new Error('facebook_sdk_unavailable'))
    }
    document.head.appendChild(script)
  })
  return sdkPromise
}

/**
 * Parse the WA_EMBEDDED_SIGNUP postMessage Meta sends during the
 * popup flow; it carries the ids of the WABA / phone number the
 * teacher just created or picked. Anything else returns null.
 */
export function parseEmbeddedSignupMessage(
  data: unknown,
): { phone_number_id?: string; waba_id?: string } | null {
  let parsed: unknown = data
  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!parsed || typeof parsed !== 'object') return null
  const msg = parsed as {
    type?: unknown
    event?: unknown
    data?: { phone_number_id?: unknown; waba_id?: unknown }
  }
  if (msg.type !== 'WA_EMBEDDED_SIGNUP') return null
  if (msg.event !== 'FINISH' && msg.event !== 'FINISH_ONLY_WABA') return null
  const out: { phone_number_id?: string; waba_id?: string } = {}
  if (typeof msg.data?.phone_number_id === 'string')
    out.phone_number_id = msg.data.phone_number_id
  if (typeof msg.data?.waba_id === 'string') out.waba_id = msg.data.waba_id
  return out
}

export class EmbeddedSignupCancelled extends Error {
  constructor() {
    super('embedded_signup_cancelled')
    this.name = 'EmbeddedSignupCancelled'
  }
}

/**
 * Open Meta's Embedded Signup popup so the teacher connects THEIR
 * OWN WhatsApp number. Resolves with the one-time `code` (plus the
 * ids from the postMessage, when Meta sent them) for the backend to
 * exchange. Rejects with EmbeddedSignupCancelled when the teacher
 * closes the popup without finishing.
 */
export async function launchEmbeddedSignup(
  config: EmbeddedSignupConfig,
): Promise<EmbeddedSignupResult> {
  const fb = await loadFacebookSdk(config.appId)
  return new Promise<EmbeddedSignupResult>((resolve, reject) => {
    let ids: { phone_number_id?: string; waba_id?: string } = {}
    const onMessage = (event: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return
      const parsed = parseEmbeddedSignupMessage(event.data)
      if (parsed) ids = { ...ids, ...parsed }
    }
    window.addEventListener('message', onMessage)
    fb.login(
      (response) => {
        window.removeEventListener('message', onMessage)
        const code = response.authResponse?.code
        if (!code) {
          reject(new EmbeddedSignupCancelled())
          return
        }
        resolve({ code, ...ids })
      },
      {
        config_id: config.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, sessionInfoVersion: '3' },
      },
    )
  })
}
