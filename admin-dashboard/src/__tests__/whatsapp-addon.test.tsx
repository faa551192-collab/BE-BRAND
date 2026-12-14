/**
 * WhatsApp automation add-on card (owner decision Dec 14):
 * manual wa.me is included FREE; automatic sending is an optional
 * PAID add-on activated only after a platform admin confirms the
 * Vodafone Cash / InstaPay claim. The card must never render a
 * pending claim as active and never invent an unconfigured price.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WhatsAppAddonCard } from '../components/WhatsAppAddonCard'
import { LanguageProvider } from '../lib/i18n'
import { normalizeWhatsAppAddon } from '../lib/whatsappSettings'

afterEach(() => {
  vi.restoreAllMocks()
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

function addonView(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: 'org-1',
    manual_included: true,
    automation: {
      addon_key: 'whatsapp_automation',
      active: false,
      status: 'inactive',
      current_period_start: null,
      current_period_end: null,
      price_piasters: 39900,
      price_configured: true,
      period_days: 30,
      currency: 'EGP',
      open_invoice_id: null,
      open_invoice_number: null,
      claim_status: null,
      claim_method: null,
      claim_rejection_reason: null,
      ...overrides,
    },
  }
}

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/auth/csrf'))
      return jsonResponse(200, { csrf_token: 'csrf-test' })
    return handler(String(url), init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderCard(onInvoiceReady?: () => void) {
  return render(
    <LanguageProvider>
      <WhatsAppAddonCard orgId="org-1" onInvoiceReady={onInvoiceReady} />
    </LanguageProvider>,
  )
}

describe('WhatsAppAddonCard', () => {
  it('manual free + inactive automation + configured price; buy posts purchase', async () => {
    const calls: Array<{ url: string; method: string }> = []
    mockFetch((url, init) => {
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.endsWith('/whatsapp/addon/purchase')) {
        const view = addonView({
          open_invoice_id: 'inv-1',
          open_invoice_number: 'WA-202612-ABC',
        })
        return jsonResponse(201, {
          ...view,
          invoice: { id: 'inv-1', invoice_number: 'WA-202612-ABC' },
          created: true,
        })
      }
      return jsonResponse(200, addonView())
    })
    const onInvoiceReady = vi.fn()
    const user = userEvent.setup()
    renderCard(onInvoiceReady)

    expect(
      await screen.findByText(/الواتساب اليدوي: مشمول مجانًا/),
    ).toBeInTheDocument()
    expect(screen.getAllByText(/الإرسال التلقائي مش مفعّل/).length).toBeGreaterThan(0)
    expect(screen.getByText(/399/)).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /اشتري إضافة الإرسال التلقائي/ }),
    )
    expect(
      calls.some(
        (c) =>
          c.method === 'POST' && c.url.endsWith('/whatsapp/addon/purchase'),
      ),
    ).toBe(true)
    expect(onInvoiceReady).toHaveBeenCalled()
    // Buying alone does NOT activate: still not active afterwards.
    expect(screen.getAllByText(/الإرسال التلقائي مش مفعّل/).length).toBeGreaterThan(0)
  })

  it('pending confirmation is not active and blocks a second buy', async () => {
    mockFetch(() =>
      jsonResponse(
        200,
        addonView({
          status: 'pending_confirmation',
          open_invoice_id: 'inv-1',
          claim_status: 'pending_confirmation',
          claim_method: 'vodafone_cash',
        }),
      ),
    )
    renderCard()
    expect(
      await screen.findByText(/قيد تأكيد إدارة المنصة/),
    ).toBeInTheDocument()
    const buy = screen.getByRole('button', {
      name: /اشتري إضافة الإرسال التلقائي/,
    }) as HTMLButtonElement
    expect(buy.disabled).toBe(true)
  })

  it('active shows the period end and offers renewal', async () => {
    mockFetch(() =>
      jsonResponse(
        200,
        addonView({
          active: true,
          status: 'active',
          current_period_start: '2026-12-14T00:00:00Z',
          current_period_end: '2027-01-13T00:00:00Z',
        }),
      ),
    )
    renderCard()
    expect(
      await screen.findByText(/الإرسال التلقائي مفعّل حتى/),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /جدّد إضافة الإرسال التلقائي/ }),
    ).toBeInTheDocument()
  })

  it('unconfigured price: honest copy, buy disabled, no invented price', async () => {
    mockFetch(() =>
      jsonResponse(
        200,
        addonView({ price_piasters: null, price_configured: false }),
      ),
    )
    renderCard()
    expect(
      await screen.findByText(/سعر الإضافة لسه ما اتحددش/),
    ).toBeInTheDocument()
    const buy = screen.getByRole('button', {
      name: /اشتري إضافة الإرسال التلقائي/,
    }) as HTMLButtonElement
    expect(buy.disabled).toBe(true)
  })

  it('normalize never renders a non-active status as active', () => {
    expect(
      normalizeWhatsAppAddon({
        active: true,
        status: 'pending_confirmation',
      }).active,
    ).toBe(false)
    expect(normalizeWhatsAppAddon(null).status).toBe('inactive')
    expect(
      normalizeWhatsAppAddon({
        price_piasters: 0,
        price_configured: true,
      }).price_configured,
    ).toBe(false)
  })
})
