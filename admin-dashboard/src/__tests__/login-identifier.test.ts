// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { login, loginPayload } from '../lib/api'
import { apiErrorLabel } from '../lib/i18n'
import { arStrings } from '../lib/strings-ar'
import { enStrings } from '../lib/strings-en'
describe('email-or-phone login payload', () => {
  it('sends legacy email key for old API', () => {
    expect(loginPayload(' demo@bebrand.demo ', 'secret')).toEqual({identifier:'demo@bebrand.demo',email:'demo@bebrand.demo',password:'secret'})
  })
  it('normalizes Arabic phone digits', () => {
    expect(loginPayload('٠١٠١٢٣٤٥٦٧٨','secret')).toEqual({identifier:'01012345678',phone:'01012345678',password:'secret'})
  })
  it('normalizes Eastern Arabic digits and phone separators without email key', () => {
    expect(loginPayload('(۰۱۰) ۱۲۳۴-۵۶۷۸','secret')).toEqual({identifier:'01012345678',phone:'01012345678',password:'secret'})
  })
})

describe('phone login against a stale API that still requires email', () => {
  it('retries once with the legacy email key carrying the phone number', async () => {
    const bodies: unknown[] = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrf_token: 'csrf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      bodies.push(JSON.parse(String(init?.body)))
      if (bodies.length === 1) {
        // Live symptom after the 28-file batch: the deployed API
        // schema still has `email: str` (required), so the clean
        // phone payload 422s with "email: Field required".
        return new Response(
          JSON.stringify({
            error: {
              code: 'validation_error',
              message: 'Validation failed.',
              details: [
                { loc: ['body', 'email'], msg: 'Field required', type: 'missing' },
              ],
            },
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ status: 'ok', expires_in: 900 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      await expect(login('01012345678', 'secret')).resolves.toMatchObject({
        status: 'ok',
      })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(bodies).toEqual([
      { identifier: '01012345678', phone: '01012345678', password: 'secret' },
      {
        identifier: '01012345678',
        phone: '01012345678',
        email: '01012345678',
        password: 'secret',
      },
    ])
  })

  it('does not retry a plain wrong-password 401', async () => {
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1
        return new Response(
          JSON.stringify({
            error: {
              code: 'unauthorized',
              message: 'Invalid phone number or password.',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )
    try {
      await expect(login('01012345678', 'wrong')).rejects.toMatchObject({
        status: 401,
      })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(calls).toBe(1)
  })
})

describe('Arabic validation messages never leak English', () => {
  it('translates the email-required 422 into Arabic', () => {
    const label = apiErrorLabel(arStrings, 'email: Field required')
    expect(label).toContain(arStrings.email)
    expect(label).not.toMatch(/[A-Za-z]/)
  })

  it('does not leak an unmapped English field name in Arabic UI', () => {
    const label = apiErrorLabel(arStrings, 'student_ids: Field required')
    expect(label).not.toMatch(/[A-Za-z]/)
    expect(label).not.toBe(arStrings.unknownError)
  })

  it('English UI keeps the exact field name', () => {
    expect(apiErrorLabel(enStrings, 'student_ids: Field required')).toContain(
      'student ids',
    )
  })

  it('login forms opt out of native browser validation bubbles', () => {
    // Without noValidate the browser shows its own English bubble
    // ("Please fill out this field") and blocks submit before the
    // Arabic zod messages can render.
    const loginSource = readFileSync('src/pages/Login.tsx', 'utf8')
    const forms = loginSource.match(/<form\b[^>]*>/g) ?? []
    expect(forms.length).toBeGreaterThan(0)
    for (const form of forms) expect(form).toContain('noValidate')
  })
})
