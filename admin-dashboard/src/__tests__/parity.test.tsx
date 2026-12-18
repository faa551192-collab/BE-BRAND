import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/auth', () => ({ useAuth: () => ({ orgId: 'org-1', user: { full_name: 'أحمد محمد' } }) }))
vi.mock('../lib/hooks', () => ({ useApi: (path: string|null) => ({
  data: path?.includes('/exams/e1') && !path?.includes('/take') ? { id:'e1', title:'امتحان', mode:'mcq', forms_url:null }
    : path?.includes('/push/status') ? { enabled: false, public_key: null }
    : path?.includes('/take') ? { title: 'امتحان', total_marks: 30, time_limit_minutes: 25,
        deadline_at: new Date(Date.now() + 25*60000).toISOString(), submitted: false,
        questions: [{ id: 'q1', question_text: 'She ___ home.', options: ['go','goes'] }] }
    : path?.includes('/payment-methods') ? { vodafone_cash_configured: true, instapay_configured: false,
        vodafone_cash_number: '01000000000', instapay_handle: null, instapay_link: null }
    : { id: 'org-1', name: 'Be Brand', slug: 'be-brand', primary_color: '#111111',
        accent_color: '#737373', login_theme: 'branded', theme_preset: 'mono',
        landing_public: true, public_links: {}, is_brand_org: true },
  error: null, loading: false, reload: vi.fn() }) }))
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<object>()),
  useParams: () => ({ examId: 'e1', materialId: 'm1' }) }))
import { IdentityEditor, PaymentMethods, PushSubscribe, ExamTake } from '../pages/parity'
import { ChampionEntrance } from '../components/champion'
import { soundsEnabled, setSoundsEnabled } from '../lib/sounds'
import { Watch } from '../pages/public'

describe('remaining parity', () => {
  it('champion entrance blue hero', () => {
    render(<ChampionEntrance name="أحمد محمد" title="بطل الأسبوع" pointsLabel="142 نقطة"/>)
    expect(screen.getByTestId('champion-entrance')).toBeInTheDocument()
    expect(screen.getByText('أحمد محمد')).toBeInTheDocument() })
  it('sound toggle persists', () => {
    setSoundsEnabled(false); expect(soundsEnabled()).toBe(false)
    setSoundsEnabled(true); expect(soundsEnabled()).toBe(true) })
  it('identity editor fields', () => { render(<IdentityEditor/>)
    expect(screen.getByText('حفظ الهوية')).toBeInTheDocument()
    expect(screen.getByText(/الصفحة العامة ظاهرة/)).toBeInTheDocument() })
  it('payment methods vodafone + instapay only', () => { render(<PaymentMethods/>)
    expect(screen.getByText(/فودافون كاش وInstaPay فقط/)).toBeInTheDocument()
    expect(screen.getByDisplayValue('01000000000')).toBeInTheDocument() })
  it('push honest when VAPID off', () => { render(<PushSubscribe/>)
    expect(screen.getByText(/لم تُضبط مفاتيح VAPID/)).toBeInTheDocument()
    expect(screen.queryByText('تفعيل الإشعارات')).not.toBeInTheDocument() })
  it('exam take timer + questions', () => { render(<ExamTake/>)
    expect(screen.getByText(/الوقت المتبقي/)).toBeInTheDocument()
    expect(screen.getByText(/She ___ home/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(/goes/))
    expect(screen.getByText('تسليم الامتحان')).toBeInTheDocument() })
  it('lesson watermark overlay', () => { render(<Watch/>)
    expect(screen.getByTestId('lesson-watermark')).toHaveTextContent('أحمد محمد') })
})
