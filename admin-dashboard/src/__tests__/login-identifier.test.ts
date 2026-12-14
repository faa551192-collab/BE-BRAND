import { describe, expect, it } from 'vitest'
import { loginPayload } from '../lib/api'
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
