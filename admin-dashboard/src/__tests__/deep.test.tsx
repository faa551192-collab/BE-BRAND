import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/auth', () => ({ useAuth: () => ({ orgId: 'org-1' }) }))
vi.mock('../lib/hooks', () => ({ useApi: () => ({ data: { items: [{ id: 'g1', name: 'مجموعة أ' }], total: 1, status: 'disconnected', templates: [] }, error: null, loading: false, reload: vi.fn() }) }))
import { QrScan, McqEditor, PrintSheets, BulkImport, WhatsAppSettings, Leaderboard, Branches, ExportsSecurity } from '../pages/deep'
describe('deep parity features', () => {
  it('qr scan manual fallback', () => { render(<QrScan/>); expect(screen.getByText(/امسح وسجل/)).toBeInTheDocument(); expect(screen.getByText('تسجيل الحضور')).toBeInTheDocument() })
  it('mcq editor', () => { render(<McqEditor/>); expect(screen.getByText(/حرر أسئلة/)).toBeInTheDocument(); expect(screen.getByText('سؤال جديد')).toBeInTheDocument() })
  it('print sheets', () => { render(<PrintSheets/>); expect(screen.getByText(/اطبع كشف/)).toBeInTheDocument() })
  it('bulk import', () => { render(<BulkImport/>); expect(screen.getByText(/استورد طلابك/)).toBeInTheDocument() })
  it('whatsapp settings', () => { render(<WhatsAppSettings/>); expect(screen.getByText(/واتساب من رقمك/)).toBeInTheDocument() })
  it('leaderboard champion', () => { render(<Leaderboard/>); expect(screen.getByText('الأسبوع')).toBeInTheDocument() })
  it('branches', () => { render(<Branches/>); expect(screen.getByText('كلها')).toBeInTheDocument() })
  it('exports and 2fa', () => { render(<ExportsSecurity/>); expect(screen.getByText('وأمان')).toBeInTheDocument() })
})
