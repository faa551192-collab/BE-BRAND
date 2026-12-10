/**
 * WhatsApp normalizer tests (Phase 18) — Egyptian numbers in every
 * stored shape must become a wa.me/20xxxxxxxxxx link; anything that
 * is not a readable Egyptian mobile must return null, never a
 * broken link.
 */
import { describe, expect, it } from 'vitest'
import {
  normalizeEgyptianPhone,
  whatsappShareUrl,
  whatsappUrl,
} from '../lib/whatsapp'

describe('normalizeEgyptianPhone', () => {
  it('passes a plain 01 number through with the 20 country code', () => {
    expect(normalizeEgyptianPhone('01155795190')).toBe('201155795190')
  })

  it('strips spaces and dashes', () => {
    expect(normalizeEgyptianPhone('0115 579 5190')).toBe('201155795190')
    expect(normalizeEgyptianPhone('0115-579-5190')).toBe('201155795190')
    expect(normalizeEgyptianPhone('(011) 5579-5190')).toBe('201155795190')
  })

  it('accepts +20, 0020 and bare 20 prefixes', () => {
    expect(normalizeEgyptianPhone('+201155795190')).toBe('201155795190')
    expect(normalizeEgyptianPhone('+20 115 579 5190')).toBe('201155795190')
    expect(normalizeEgyptianPhone('00201155795190')).toBe('201155795190')
    expect(normalizeEgyptianPhone('201155795190')).toBe('201155795190')
  })

  it('accepts every Egyptian mobile prefix (010/011/012/015)', () => {
    expect(normalizeEgyptianPhone('01012345678')).toBe('201012345678')
    expect(normalizeEgyptianPhone('01234567890')).toBe('201234567890')
    expect(normalizeEgyptianPhone('01512345678')).toBe('201512345678')
  })

  it('rejects null, empty, landlines and wrong-length numbers', () => {
    expect(normalizeEgyptianPhone(null)).toBeNull()
    expect(normalizeEgyptianPhone(undefined)).toBeNull()
    expect(normalizeEgyptianPhone('')).toBeNull()
    expect(normalizeEgyptianPhone('0223456789')).toBeNull() // landline: no 01 prefix
    expect(normalizeEgyptianPhone('0115579519')).toBeNull() // 10 digits
    expect(normalizeEgyptianPhone('011557951900')).toBeNull() // 12 digits
    expect(normalizeEgyptianPhone('0115579519a')).toBeNull() // letters
    expect(normalizeEgyptianPhone('+1 555 123 4567')).toBeNull() // not Egyptian
  })
})

describe('whatsappUrl', () => {
  it('builds a wa.me chat link, with an optional prefilled message', () => {
    expect(whatsappUrl('01155795190')).toBe('https://wa.me/201155795190')
    expect(whatsappUrl('01155795190', 'أهلاً')).toBe(
      'https://wa.me/201155795190?text=%D8%A3%D9%87%D9%84%D8%A7%D9%8B',
    )
  })

  it('returns null when the number is unusable', () => {
    expect(whatsappUrl(null)).toBeNull()
    expect(whatsappUrl('not a number')).toBeNull()
  })
})

describe('whatsappShareUrl', () => {
  it('builds a contact-picker share link', () => {
    expect(whatsappShareUrl('رابط الدعوة: https://example.com/invite/abc')).toBe(
      'https://wa.me/?text=%D8%B1%D8%A7%D8%A8%D8%B7%20%D8%A7%D9%84%D8%AF%D8%B9%D9%88%D8%A9%3A%20https%3A%2F%2Fexample.com%2Finvite%2Fabc',
    )
  })
})
