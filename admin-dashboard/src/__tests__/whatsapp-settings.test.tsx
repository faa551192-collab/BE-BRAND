/**
 * Per-teacher WhatsApp settings tests — aligned to the ACTUAL
 * backend contract (backend/app/routers/whatsapp.py +
 * whatsapp_config.py config_view):
 *   GET  /organizations/{id}/whatsapp
 *   POST /organizations/{id}/whatsapp/connect/manual
 *        { phone_number_id, access_token, waba_id?, display_number? }
 *   POST /organizations/{id}/whatsapp/connect/embedded-signup
 *        { code, waba_id, phone_number_id, display_number? }
 *   POST /organizations/{id}/whatsapp/test-status
 *   POST /organizations/{id}/whatsapp/disconnect
 *   GET  /organizations/{id}/whatsapp/templates
 * View fields: display_number (not display_phone_number),
 * connection_method (not connected_via), status incl. 'error' +
 * last_error, templates[], embedded_signup {available, app_id,
 * config_id} from the server (not build-time env). Manual connect
 * lands 'pending'; only test-status can make it 'connected'; the
 * access token is required on EVERY manual connect.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WhatsAppSettingsCard } from '../components/WhatsAppSettingsCard'
import { LanguageProvider } from '../lib/i18n'
import {
  embeddedSignupConfig,
  getWhatsAppTemplates,
  normalizeWhatsAppSettings,
  parseEmbeddedSignupMessage,
} from '../lib/whatsappSettings'

afterEach(() => {
  vi.restoreAllMocks()
  delete (window as { FB?: unknown }).FB
})

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

type Handler = (url: string, init?: RequestInit) => unknown

function mockFetch(handler: Handler) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/auth/csrf'))
      return jsonResponse(200, { csrf_token: 'test-csrf' })
    return handler(String(url), init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

/** The backend config_view shape, verbatim field names. */
function view(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: 'org-1',
    status: 'disconnected',
    connected: false,
    connection_method: null,
    phone_number_id: null,
    waba_id: null,
    display_number: null,
    has_access_token: false,
    token_expires_at: null,
    connected_at: null,
    last_verified_at: null,
    last_error: null,
    templates: [
      {
        name: 'be_absence_alert',
        category: 'utility',
        language: 'ar',
        status: 'unknown',
      },
    ],
    templates_checked_at: null,
    manual_fallback_available: true,
    embedded_signup: { available: false, app_id: null, config_id: null },
    ...overrides,
  }
}

const PENDING_MANUAL = view({
  status: 'pending',
  connection_method: 'manual',
  phone_number_id: '111222333',
  waba_id: '444555666',
  display_number: '+201155795190',
  has_access_token: true,
})

function renderCard() {
  return render(
    <LanguageProvider>
      <WhatsAppSettingsCard orgId="org-1" />
    </LanguageProvider>,
  )
}

describe('WhatsAppSettingsCard', () => {
  it('disconnected + embedded_signup unavailable: honest disabled button, own-number copy, wa.me fallback', async () => {
    mockFetch(() => jsonResponse(200, view()))
    renderCard()

    expect(await screen.findByText('مش مربوط')).toBeInTheDocument()
    expect(screen.getAllByText(/من رقمك انت/).length).toBeGreaterThan(0)
    const connect = screen.getByRole('button', {
      name: /اربط رقم واتساب بتاعي/,
    }) as HTMLButtonElement
    expect(connect.disabled).toBe(true)
    expect(screen.getByText(/الربط السريع بزر واحد لسه مش مفعّل/)).toBeInTheDocument()
    expect(screen.getByText(/روابط wa\.me/)).toBeInTheDocument()
    // No disconnect/verify while disconnected.
    expect(screen.queryByRole('button', { name: /فصل الرقم/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /تحقق من الربط/ })).toBeNull()
  })

  it('manual connect POSTs connect/manual with backend field names and lands pending', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    mockFetch((url, init) => {
      const method = init?.method ?? 'GET'
      calls.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      })
      if (url.endsWith('/whatsapp/connect/manual'))
        return jsonResponse(200, PENDING_MANUAL)
      return jsonResponse(200, view())
    })
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مش مربوط')

    await user.click(screen.getByRole('button', { name: /ربط يدوي/ }))
    await user.type(screen.getByLabelText(/رقم واتساب بتاعك/), '+201155795190')
    await user.type(screen.getByLabelText(/Phone Number ID/), '111222333')
    await user.type(screen.getByLabelText(/WABA ID/), '444555666')
    const token = screen.getByLabelText(/Access Token/) as HTMLInputElement
    expect(token.type).toBe('password')
    await user.type(token, 'secret-token-value')
    await user.click(screen.getByRole('button', { name: /حفظ وربط الرقم/ }))

    // Backend lands 'pending' — never fake-connected.
    expect(await screen.findByText('قيد التفعيل')).toBeInTheDocument()
    const post = calls.find((c) => c.url.endsWith('/connect/manual'))
    expect(post?.method).toBe('POST')
    expect(post?.url).toContain('/organizations/org-1/whatsapp/connect/manual')
    expect(post?.body).toEqual({
      phone_number_id: '111222333',
      access_token: 'secret-token-value',
      waba_id: '444555666',
      display_number: '+201155795190',
    })
    // Write-only: token wiped from the form, never shown back.
    expect(
      (screen.getByLabelText(/Access Token/) as HTMLInputElement).value,
    ).toBe('')
    expect(screen.queryByDisplayValue('secret-token-value')).toBeNull()
  })

  it('manual connect omits empty optional waba_id/display_number', async () => {
    const bodies: unknown[] = []
    mockFetch((url, init) => {
      if (url.endsWith('/whatsapp/connect/manual')) {
        bodies.push(JSON.parse(String(init?.body)))
        return jsonResponse(
          200,
          view({
            status: 'pending',
            connection_method: 'manual',
            phone_number_id: '111222333',
            has_access_token: true,
          }),
        )
      }
      return jsonResponse(200, view())
    })
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مش مربوط')
    await user.click(screen.getByRole('button', { name: /ربط يدوي/ }))
    await user.type(screen.getByLabelText(/Phone Number ID/), '111222333')
    await user.type(screen.getByLabelText(/Access Token/), 'secret-token-value')
    await user.click(screen.getByRole('button', { name: /حفظ وربط الرقم/ }))

    expect(await screen.findByText('قيد التفعيل')).toBeInTheDocument()
    expect(bodies).toEqual([
      { phone_number_id: '111222333', access_token: 'secret-token-value' },
    ])
  })

  it('saved token does NOT waive re-entry: manual connect without a token is refused in place', async () => {
    const fetchFn = mockFetch(() =>
      jsonResponse(
        200,
        view({
          status: 'connected',
          connected: true,
          connection_method: 'manual',
          phone_number_id: '111222333',
          waba_id: '444555666',
          display_number: '+201155795190',
          has_access_token: true,
        }),
      ),
    )
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مربوط وشغال')
    expect(screen.getByText(/الرسايل بتطلع دلوقتي من رقمك/)).toBeInTheDocument()
    expect(screen.getByText('+201155795190')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /ربط يدوي/ }))
    const token = screen.getByLabelText(/Access Token/) as HTMLInputElement
    expect(token.value).toBe('')
    await user.click(screen.getByRole('button', { name: /حفظ وربط الرقم/ }))

    expect(await screen.findByText(/اكتب الـ Access Token/)).toBeInTheDocument()
    expect(
      fetchFn.mock.calls.some(([url]) =>
        String(url).endsWith('/whatsapp/connect/manual'),
      ),
    ).toBe(false)
  })

  it('disconnect asks first, then POSTs disconnect and shows disconnected', async () => {
    const calls: Array<{ url: string; method: string }> = []
    mockFetch((url, init) => {
      calls.push({ url, method: init?.method ?? 'GET' })
      if (url.endsWith('/whatsapp/disconnect'))
        return jsonResponse(200, view())
      return jsonResponse(
        200,
        view({
          status: 'connected',
          connected: true,
          connection_method: 'manual',
          phone_number_id: '111222333',
          display_number: '+201155795190',
          has_access_token: true,
        }),
      )
    })
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مربوط وشغال')

    await user.click(screen.getByRole('button', { name: /فصل الرقم/ }))
    expect(
      await screen.findByText(/تفصل رقم واتساب بتاعك؟/),
    ).toBeInTheDocument()
    expect(calls.some((c) => c.url.endsWith('/disconnect'))).toBe(false)

    const confirmButtons = screen.getAllByRole('button', { name: /فصل الرقم/ })
    await user.click(confirmButtons[confirmButtons.length - 1])
    expect(await screen.findByText('مش مربوط')).toBeInTheDocument()
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url.endsWith('/organizations/org-1/whatsapp/disconnect'),
      ),
    ).toBe(true)
  })

  it('pending -> verify POSTs test-status -> connected with template status', async () => {
    const calls: Array<{ url: string; method: string }> = []
    mockFetch((url, init) => {
      calls.push({ url, method: init?.method ?? 'GET' })
      if (url.endsWith('/whatsapp/test-status'))
        return jsonResponse(
          200,
          view({
            status: 'connected',
            connected: true,
            connection_method: 'manual',
            phone_number_id: '111222333',
            waba_id: '444555666',
            display_number: '+201155795190',
            has_access_token: true,
            templates: [
              {
                name: 'be_absence_alert',
                category: 'utility',
                language: 'ar',
                status: 'approved',
              },
            ],
            templates_checked_at: '2026-12-13T20:00:00+00:00',
          }),
        )
      return jsonResponse(200, PENDING_MANUAL)
    })
    const user = userEvent.setup()
    renderCard()
    expect(await screen.findByText('قيد التفعيل')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /تحقق من الربط/ }))
    expect(await screen.findByText('مربوط وشغال')).toBeInTheDocument()
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url.endsWith('/organizations/org-1/whatsapp/test-status'),
      ),
    ).toBe(true)
    expect(screen.getByText('be_absence_alert')).toBeInTheDocument()
    expect(screen.getByText('معتمد')).toBeInTheDocument()
  })

  it('error status shows the danger badge and backend last_error', async () => {
    mockFetch(() =>
      jsonResponse(
        200,
        view({
          status: 'error',
          connection_method: 'manual',
          phone_number_id: '111222333',
          display_number: '+201155795190',
          has_access_token: true,
          last_error: 'Meta refused the request (HTTP 401): bad token',
        }),
      ),
    )
    renderCard()
    expect(await screen.findByText('فيه مشكلة في الربط')).toBeInTheDocument()
    expect(screen.getByText(/Meta refused the request/)).toBeInTheDocument()
    // Verify + disconnect stay available from the error state.
    expect(screen.getByRole('button', { name: /تحقق من الربط/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /فصل الرقم/ })).toBeInTheDocument()
  })

  it('Embedded Signup config comes from the backend view; POSTs code + both ids to connect/embedded-signup', async () => {
    const login = vi.fn(
      (
        cb: (r: { authResponse: { code: string } }) => void,
        options: Record<string, unknown>,
      ) => {
        expect(options.config_id).toBe('config-456')
        expect(options.response_type).toBe('code')
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'https://www.facebook.com',
            data: JSON.stringify({
              type: 'WA_EMBEDDED_SIGNUP',
              event: 'FINISH',
              data: { phone_number_id: '999888777', waba_id: '777666555' },
            }),
          }),
        )
        cb({ authResponse: { code: 'one-time-code' } })
      },
    )
    ;(window as { FB?: unknown }).FB = { init: vi.fn(), login }

    const posts: Array<{ url: string; body: unknown }> = []
    mockFetch((url, init) => {
      if (init?.method === 'POST') {
        posts.push({ url, body: JSON.parse(String(init.body)) })
        return jsonResponse(
          200,
          view({
            status: 'pending',
            connection_method: 'embedded_signup',
            phone_number_id: '999888777',
            waba_id: '777666555',
            has_access_token: true,
            embedded_signup: {
              available: true,
              app_id: 'app-123',
              config_id: 'config-456',
            },
            note: "Status stays 'pending' until test-status verifies.",
          }),
        )
      }
      return jsonResponse(
        200,
        view({
          embedded_signup: {
            available: true,
            app_id: 'app-123',
            config_id: 'config-456',
          },
        }),
      )
    })
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مش مربوط')
    const connect = screen.getByRole('button', {
      name: /اربط رقم واتساب بتاعي/,
    }) as HTMLButtonElement
    expect(connect.disabled).toBe(false)
    await user.click(connect)

    expect(await screen.findByText('قيد التفعيل')).toBeInTheDocument()
    expect(posts).toEqual([
      {
        url: expect.stringContaining(
          '/organizations/org-1/whatsapp/connect/embedded-signup',
        ),
        body: {
          code: 'one-time-code',
          waba_id: '777666555',
          phone_number_id: '999888777',
        },
      },
    ])
  })

  it('Embedded Signup without ids from the popup posts nothing and says so', async () => {
    const login = vi.fn(
      (cb: (r: { authResponse: { code: string } }) => void) => {
        cb({ authResponse: { code: 'one-time-code' } })
      },
    )
    ;(window as { FB?: unknown }).FB = { init: vi.fn(), login }
    const fetchFn = mockFetch(() =>
      jsonResponse(
        200,
        view({
          embedded_signup: {
            available: true,
            app_id: 'app-123',
            config_id: 'config-456',
          },
        }),
      ),
    )
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('مش مربوط')
    await user.click(screen.getByRole('button', { name: /اربط رقم واتساب بتاعي/ }))

    expect(
      await screen.findByText(/من غير ما ميتا تبعت بيانات الرقم/),
    ).toBeInTheDocument()
    expect(
      fetchFn.mock.calls.some(([url]) =>
        String(url).includes('/connect/embedded-signup'),
      ),
    ).toBe(false)
  })
})

describe('whatsapp settings client helpers', () => {
  it('embeddedSignupConfig needs available + BOTH ids from the backend view', () => {
    expect(embeddedSignupConfig(null)).toBeNull()
    expect(
      embeddedSignupConfig({ available: false, app_id: 'a', config_id: 'c' }),
    ).toBeNull()
    expect(
      embeddedSignupConfig({ available: true, app_id: 'a', config_id: null }),
    ).toBeNull()
    expect(
      embeddedSignupConfig({ available: true, app_id: null, config_id: 'c' }),
    ).toBeNull()
    expect(
      embeddedSignupConfig({ available: true, app_id: ' a ', config_id: 'c' }),
    ).toEqual({ appId: 'a', configId: 'c' })
  })

  it('normalize keeps backend field names incl. error + templates, defaults the rest', () => {
    const normalized = normalizeWhatsAppSettings(
      view({
        status: 'error',
        display_number: '+201155795190',
        connection_method: 'embedded_signup',
        last_error: 'boom',
      }) as never,
    )
    expect(normalized.status).toBe('error')
    expect(normalized.connected).toBe(false)
    expect(normalized.display_number).toBe('+201155795190')
    expect(normalized.connection_method).toBe('embedded_signup')
    expect(normalized.last_error).toBe('boom')
    expect(normalized.templates).toHaveLength(1)
    expect(normalizeWhatsAppSettings(null).status).toBe('disconnected')
    expect(normalizeWhatsAppSettings(undefined).templates).toEqual([])
  })

  it('getWhatsAppTemplates GETs /templates and normalizes the view', async () => {
    const urls: string[] = []
    mockFetch((url) => {
      urls.push(url)
      return jsonResponse(200, {
        organization_id: 'org-1',
        status: 'connected',
        templates: [
          {
            name: 'be_absence_alert',
            category: 'utility',
            language: 'ar',
            status: 'approved',
          },
        ],
        templates_checked_at: '2026-12-13T20:00:00+00:00',
      })
    })
    const result = await getWhatsAppTemplates('org-1')
    expect(urls[0]).toContain('/organizations/org-1/whatsapp/templates')
    expect(result.status).toBe('connected')
    expect(result.templates[0]).toEqual({
      name: 'be_absence_alert',
      category: 'utility',
      language: 'ar',
      status: 'approved',
      body: '',
      params: [],
      examples: [],
      description: '',
    })
  })

  it('parses only WA_EMBEDDED_SIGNUP FINISH messages', () => {
    expect(
      parseEmbeddedSignupMessage(
        JSON.stringify({
          type: 'WA_EMBEDDED_SIGNUP',
          event: 'FINISH',
          data: { phone_number_id: '1', waba_id: '2' },
        }),
      ),
    ).toEqual({ phone_number_id: '1', waba_id: '2' })
    expect(parseEmbeddedSignupMessage('not json')).toBeNull()
    expect(
      parseEmbeddedSignupMessage({ type: 'OTHER', event: 'FINISH', data: {} }),
    ).toBeNull()
    expect(
      parseEmbeddedSignupMessage({
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'CANCEL',
        data: { phone_number_id: '1' },
      }),
    ).toBeNull()
  })
})
