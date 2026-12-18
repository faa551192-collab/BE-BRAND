import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/auth', () => ({ useAuth: () => ({ orgId: 'org-1' }) }))
vi.mock('../lib/hooks', () => ({ useApi: () => ({ data: { items: [{ id: 'g1', name: 'مجموعة أ' }], total: 1, status: 'disconnected', templates: [] }, error: null, loading: false, reload: vi.fn() }) }))
import { QrScan, McqEditor, PrintSheets, BulkImport, WhatsAppSettings, Leaderboard, Branches, ExportsSecurity } from '../pages/deep'
describe('deep parity features', () => {
  it('qr scan manual fallback', () => { render(<QrScan/>); expect(screen.getByText(/امسح رمز QR/)).toBeInTheDocument(); expect(screen.getAllByText('تسجيل الحضور')[0]).toBeInTheDocument() })
  it('mcq editor', () => { render(<McqEditor/>); expect(screen.getByText(/محرر الامتحان/)).toBeInTheDocument(); expect(screen.getByText('أضف سؤالًا')).toBeInTheDocument() })
  it('print sheets', () => { render(<PrintSheets/>); expect(screen.getByText(/كشف المجموعة/)).toBeInTheDocument() })
  it('bulk import', () => { render(<BulkImport/>); expect(screen.getByText(/استيراد الطلاب/)).toBeInTheDocument() })
  it('whatsapp settings', () => { render(<WhatsAppSettings/>); expect(screen.getByText(/الإرسال من رقمك الخاص/)).toBeInTheDocument() })
  it('leaderboard champion', () => { render(<Leaderboard/>); expect(screen.getAllByText(/بطل الأسبوع/).length).toBeGreaterThan(0) })
  it('branches', () => { render(<Branches/>); expect(screen.getByText(/فروع المنظمة/)).toBeInTheDocument() })
  it('exports and 2fa', () => { render(<ExportsSecurity/>); expect(screen.getByText(/التصدير والأمان/)).toBeInTheDocument() })
})
