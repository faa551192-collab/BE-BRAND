import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { Title, HeroCard, Money, SearchCapsule, States, StatusChip, DayStrip } from '../components/ui'
import { date, enumLabel, gradeLabel, money, nameOr, roleLabel, text } from '../lib/format'
import { NAV } from '../lib/nav'
import { MemoryRouter } from 'react-router-dom'
describe('visual DNA identity', () => {
  it('title clean single colour no pill', () => { render(<Title>مالية الشهر</Title>); expect(screen.getByText('مالية الشهر')).toHaveClass('text-navy') })
  it('hero card renders value', () => { render(<MemoryRouter><HeroCard label="اتحصّل" value="250 ج.م"/></MemoryRouter>); expect(screen.getByText('250 ج.م')).toBeInTheDocument() })
  it('status chip is semantic-toned with arabic label + icon', () => { const { container } = render(<StatusChip value="overdue"/>); expect(screen.getByText('متأخر السداد')).toHaveClass('status-error'); expect(container.querySelector('svg')).not.toBeNull() })
  it('day strip selected day is filled capsule', () => {
    const days = [new Date('2026-12-15T12:00:00'), new Date('2026-12-16T12:00:00')]
    render(<DayStrip days={days} selected="2026-12-15" onSelect={() => {}}/>)
    const dayButtons = screen.getAllByRole('button')
    expect(dayButtons[0]).toHaveClass('day-on')
    expect(dayButtons[0]).toHaveAttribute('aria-pressed', 'true')
    expect(dayButtons[1]).not.toHaveClass('day-on')
    expect(dayButtons[1]).toHaveAttribute('aria-pressed', 'false') })
  it('error state has retry', () => { const f = vi.fn(); render(<States loading={false} error="خطأ" reload={f}><div/></States>); screen.getByRole('button').click(); expect(f).toHaveBeenCalled() })
  it('empty state', () => { render(<States loading={false} error={null} empty reload={() => {}}><div/></States>); expect(screen.getByText('لا شيء هنا بعد')).toBeInTheDocument(); expect(screen.getByText(/ستظهر العناصر هنا/)).toBeInTheDocument() })
  it('money piasters', () => { expect(money(25000)).toContain('ج.م') })
  it('nav covers all screens', () => { expect(NAV.length).toBeGreaterThanOrEqual(17) })
  it('role codes localize, never raw', () => {
    expect(roleLabel('ORGANIZATION_OWNER')).toBe('مالك المنظمة')
    expect(roleLabel('SUPER_ADMIN')).toBe('مدير المنصة')
    expect(roleLabel('STUDENT', 'en')).toBe('Student')
    expect(text('ORGANIZATION_OWNER')).toBe('مالك المنظمة') })
  it('grade codes localize everywhere', () => {
    expect(gradeLabel('prep1')).toBe('أولى إعدادي')
    expect(gradeLabel('prep3')).toBe('ثالثة إعدادي')
    expect(text('prep2')).toBe('ثانية إعدادي')
    expect(gradeLabel('prep9')).toBe('') })
  it('kind/status codes localize, unknown codes never leak', () => {
    expect(enumLabel('payment')).toBe('دفع مصروفات')
    expect(text('SOME_NEW_CODE')).toBe('')
    render(<StatusChip value="payment"/>)
    expect(screen.getByText('دفع مصروفات')).toBeInTheDocument() })
  it('money is a bidi-isolated latin-digit run with arabic unit', () => {
    const m = money(25000)
    expect(m.startsWith('\u2066')).toBe(true)
    expect(m).toContain('\u2069 ج.م')
    expect(m).toContain('250')
    const { container } = render(<Money piasters={15000}/>)
    const el = container.querySelector('[dir="ltr"]')
    expect(el).toHaveClass('bidi-isolate')
    expect(el?.textContent).toBe('150')
    expect(container.textContent).toContain('ج.م') })
  it('dates are isolated DD/MM/YYYY without locale RLM marks', () => {
    expect(date('2026-12-15T12:00:00')).toBe('\u206615/12/2026\u2069')
    expect(date('not-a-date')).toBe('') })
  it('names fall back to words, never a dash', () => {
    expect(nameOr(undefined, 'طالب بدون اسم')).toBe('طالب بدون اسم')
    expect(nameOr('—', 'طالب بدون اسم')).toBe('طالب بدون اسم')
    expect(nameOr('أحمد')).toBe('أحمد') })
  it('search capsule uses a real lucide search icon', () => {
    const { container } = render(<SearchCapsule value="" onChange={() => {}} placeholder="بحث…"/>)
    expect(container.querySelector('svg.lucide-search')).toBeTruthy() })
  it('nav icons are lucide components, not glyphs', () => {
    for (const item of NAV) expect(typeof item.icon).not.toBe('string') })
})
