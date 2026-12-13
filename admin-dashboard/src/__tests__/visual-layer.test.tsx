/**
 * Visual identity / wow layer (owner «ابدأ» Dec 12):
 * - grade codes never leak raw (sec1/sec2/sec3 + primary 1–6),
 * - shared primitives carry the Be Brand capsule/glass identity,
 * - empty states are brand moments, not plain gray text.
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LanguageProvider, gradeLabel } from '../lib/i18n'
import { STRING_TABLES } from '../lib/i18n-tables'
import { Button, Card, EmptyState, Input, Stat } from '../components/ui'

describe('grade labels (no raw codes)', () => {
  it('maps secondary + primary codes to Arabic labels', () => {
    const ar = STRING_TABLES.ar
    expect(gradeLabel(ar, 'sec1')).toBe('أولى ثانوي')
    expect(gradeLabel(ar, 'sec2')).toBe('تانية ثانوي')
    expect(gradeLabel(ar, 'sec3')).toBe('تالتة ثانوي')
    expect(gradeLabel(ar, '1')).toBe('أولى ابتدائي')
    expect(gradeLabel(ar, '6')).toBe('سادسة ابتدائي')
    expect(gradeLabel(ar, 'prep3')).toBe('تالتة إعدادي')
  })

  it('maps secondary + primary codes to English labels', () => {
    const en = STRING_TABLES.en
    expect(gradeLabel(en, 'sec1')).toBe('Secondary 1')
    expect(gradeLabel(en, 'sec3')).toBe('Secondary 3')
    expect(gradeLabel(en, '1')).toBe('Primary 1')
    expect(gradeLabel(en, '6')).toBe('Primary 6')
  })

  it('unknown codes fall back to a dash, never the raw value', () => {
    expect(gradeLabel(STRING_TABLES.ar, 'kg9')).toBe('—')
    expect(gradeLabel(STRING_TABLES.en, 'xyz')).toBe('—')
  })
})

describe('visual primitives', () => {
  it('primary button is a glowing capsule with a 48px target', () => {
    render(
      <LanguageProvider>
        <Button>ادخل</Button>
      </LanguageProvider>,
    )
    const btn = screen.getByRole('button', { name: 'ادخل' })
    expect(btn.className).toContain('bb-capsule')
    expect(btn.className).toContain('min-h-12')
  })

  it('glass card + hero card variants exist', () => {
    const { container } = render(
      <LanguageProvider>
        <Card variant="glass" className="p-5">زجاج</Card>
        <Card variant="hero" className="p-5">بطل</Card>
      </LanguageProvider>,
    )
    expect(container.querySelector('.bb-glass')).not.toBeNull()
    expect(container.querySelector('.bb-hero')).not.toBeNull()
  })

  it('input is a soft pill with visible border', () => {
    const { container } = render(
      <LanguageProvider>
        <Input aria-label="بحث" />
      </LanguageProvider>,
    )
    const input = container.querySelector('input')
    expect(input?.className).toContain('bb-pill-input')
    expect(input?.className).toContain('min-h-12')
  })

  it('empty state is a brand moment with an action slot', () => {
    const { container } = render(
      <LanguageProvider>
        <EmptyState message="لسه مفيش واجب" action={<Button>أضف واجب</Button>} />
      </LanguageProvider>,
    )
    expect(container.querySelector('.bb-empty')).not.toBeNull()
    expect(screen.getByText('لسه مفيش واجب')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'أضف واجب' })).toBeTruthy()
  })

  it('stat carries the red accent bar', () => {
    const { container } = render(
      <LanguageProvider>
        <Stat label="الطلاب" value="18" />
      </LanguageProvider>,
    )
    expect(container.querySelector('.bb-stat-bar')).not.toBeNull()
  })
})
