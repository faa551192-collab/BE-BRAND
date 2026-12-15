/**
 * Cocktail v8 (owner-approved Dec 15): white bg, giant title,
 * purple perforated ticket + ring, orange CTA, lavender today
 * card. The component must render real values passed in, show an
 * honest dash for unknown ratios, and surface offline state —
 * never invent a number or fail silently.
 */
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  CocktailCta,
  CocktailRing,
  CocktailTicket,
  CocktailTitle,
  CocktailToday,
} from '../components/cocktail'
import { LanguageProvider } from '../lib/i18n'

function wrap(ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>,
  )
}

afterEach(() => {
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('cocktail v8 ticket', () => {
  it('renders real values, perforation stats and orange CTA link', () => {
    wrap(
      <>
        <CocktailTitle
          roleChip="صاحب المنظمة"
          titleLead="فلوس الشهر في"
          titleAccent="تيكت واحد"
          subtitle="كل جنيه معروف"
        />
        <CocktailTicket
          ariaLabel="ملخص"
          label="اتحصّل لحد النهاردة"
          bigValue="48,250"
          bigUnit="جنيه"
          ring={<CocktailRing pct={78} center="78%" caption="من المتوقع" />}
          stats={[
            { value: '62,000', label: 'المتوقع' },
            { value: '13,750', label: 'المتبقي' },
            { value: 106, label: 'طالب ما دفعش' },
          ]}
        />
        <CocktailCta to="/finance">حصّل المتأخرين</CocktailCta>
        <CocktailToday
          title="حصة النهاردة — تالتة إعدادي"
          sub="اتسجلت 6 من 7 مجموعة"
          segments={{ filled: 6, total: 7 }}
        />
      </>,
    )
    expect(screen.getByText('تيكت واحد')).toBeTruthy()
    expect(screen.getByText('48,250')).toBeTruthy()
    expect(screen.getByText('62,000')).toBeTruthy()
    expect(screen.getByText('106')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'حصّل المتأخرين' }).getAttribute('href')).toBe(
      '/finance',
    )
    expect(screen.getByText('حصة النهاردة — تالتة إعدادي')).toBeTruthy()
  })

  it('unknown ratio shows dash, not an invented percent', () => {
    wrap(<CocktailRing pct={null} center="—" caption="من المتوقع" />)
    expect(screen.getByText('—')).toBeTruthy()
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('offline state is announced, not silent', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    wrap(
      <CocktailTitle roleChip="x" titleLead="a" titleAccent="b" subtitle="c" />,
    )
    expect(screen.getByRole('status')).toBeTruthy()
    act(() => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('empty today card states no session instead of blank', () => {
    wrap(
      <CocktailToday title="حصة النهاردة" sub="مفيش حصة مجدولة النهاردة" segments={{ filled: 0, total: 0 }} />,
    )
    expect(screen.getByText('مفيش حصة مجدولة النهاردة')).toBeTruthy()
  })
})

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
