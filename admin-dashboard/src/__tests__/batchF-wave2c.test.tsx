// Batch F Wave 2c: W2.11 audit labels/before-after, W2.12 receipt
// PDF is a real downloadable PDF (AR+EN), nav owner-only entries.
import { describe, it, expect } from 'vitest'
import { actionLabel, auditChange } from '../pages/trust'
import { jpegToPdf } from '../lib/receiptPdf'
import { NAV } from '../lib/nav'

describe('W2.11 audit log labels', () => {
  it('critical operations have human labels AR+EN, never raw codes', () => {
    expect(actionLabel('fees.updated', 'ar')).toBe('تعديل فاتورة')
    expect(actionLabel('payments.recorded', 'ar')).toBe('تسجيل دفعة')
    expect(actionLabel('student.updated', 'ar')).toBe('تعديل بيانات طالب')
    expect(actionLabel('org.member_role_changed', 'en'))
      .toBe('Member role changed')
    expect(actionLabel('some.new_thing', 'ar')).not.toContain('.')
  })
  it('fee edit shows old and new amount through the formatter', () => {
    const s = auditChange(
      { details: { old_amount: 13000, new_amount: 15000 } }, 'ar')
    expect(s).toContain('130')
    expect(s).toContain('150')
    expect(s).toContain('ج.م')
  })
  it('role change shows old and new role labels', () => {
    const s = auditChange(
      { details: { old_role: 'ASSISTANT', new_role: 'TEACHER' } }, 'ar')
    expect(s).toContain('مساعد')
    expect(s).toContain('مدرس')
  })
})

describe('W2.12 receipt PDF', () => {
  it('jpegToPdf produces a valid one-page PDF blob', async () => {
    // Minimal JPEG SOI/EOI bytes; structure is what we assert.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    const blob = jpegToPdf(jpeg, 1240, 1754)
    expect(blob.type).toBe('application/pdf')
    const text = await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = () => reject(r.error)
      r.readAsBinaryString(blob)
    })
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/Type /Page')
    expect(text).toContain('/DCTDecode')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })
  it('collection and audit nav entries are owner-only', () => {
    for (const to of ['/collection', '/audit-logs']) {
      const item = NAV.find(n => n.to === to)
      expect(item, to).toBeTruthy()
      expect(item!.roles).toEqual(['ORGANIZATION_OWNER'])
    }
  })
})
