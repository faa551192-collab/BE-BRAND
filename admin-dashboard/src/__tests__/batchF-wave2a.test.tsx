// Batch F Wave 2a (Dec 16 2026): W2.1 motion hex migration guard is
// in palette.test.ts (cap 0). Here: W2.2 five-states shared components
// (F4b teaching empty, error+retry, skeleton loading) and W2.3 motion
// tokens + micro-interaction primitives (press/spinner/success/shake/
// haptic fallback/swipe/pull-to-refresh, reduced-motion kill-switch).
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
import { LangProvider } from '../lib/i18n'
import { EmptyState, ErrorState, States } from '../components/states'
import { haptic, Shake, Spinner, SuccessCheck, SwipeRow, PullToRefresh } from '../components/micro'

const wrap = (ui: React.ReactNode) => render(<LangProvider>{ui}</LangProvider>)
const css = readFileSync('src/index.css', 'utf8') as string
const tokensCss = readFileSync('src/design/tokens.css', 'utf8') as string

describe('W2.2 five states', () => {
  it('empty state teaches: title + what/why/next body + single CTA, never bare', () => {
    const onClick = vi.fn()
    const { container } = wrap(<EmptyState cta={{ label: 'إضافة أول عنصر', onClick }}/>)
    expect(container.querySelector('[data-state="empty"]')).toBeTruthy()
    expect(screen.getByText('لا شيء هنا بعد')).toBeTruthy()
    expect(screen.getByText(/ستظهر العناصر هنا فور إضافتها/)).toBeTruthy()
    expect(container.textContent).not.toContain('لا توجد بيانات')
    fireEvent.click(screen.getByRole('button', { name: 'إضافة أول عنصر' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
  it('error state shows message + working retry', () => {
    const reload = vi.fn()
    wrap(<ErrorState error="تعذر تحميل البيانات" reload={reload}/>)
    expect(screen.getByRole('alert').textContent).toContain('تعذر تحميل البيانات')
    fireEvent.click(screen.getByRole('button'))
    expect(reload).toHaveBeenCalledOnce()
  })
  it('States: loading=skeleton (aria-busy), error, empty, success children', () => {
    const { container, rerender } = wrap(
      <States loading error={null} reload={vi.fn()}><p>محتوى</p></States>)
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.queryByText('محتوى')).toBeNull()
    rerender(<LangProvider><States loading={false} error="خطأ" reload={vi.fn()}><p>محتوى</p></States></LangProvider>)
    expect(screen.getByRole('alert')).toBeTruthy()
    rerender(<LangProvider><States loading={false} error={null} empty reload={vi.fn()}><p>محتوى</p></States></LangProvider>)
    expect(container.querySelector('[data-state="empty"]')).toBeTruthy()
    rerender(<LangProvider><States loading={false} error={null} reload={vi.fn()}><p>محتوى</p></States></LangProvider>)
    expect(screen.getByText('محتوى')).toBeTruthy()
  })
})

describe('W2.3 motion tokens + micro-interactions', () => {
  it('motion tokens: durations 150/250/350 + enter/exit easings + empty icon token', () => {
    for (const t of ['--bb-dur-150: 150ms', '--bb-dur-250: 250ms', '--bb-dur-350: 350ms',
      '--bb-ease-enter:', '--bb-ease-exit:', '--icon-empty-size: 48px'])
      expect(tokensCss).toContain(t)
  })
  it('press 0.97 + shadow collapse via tokens; shake/success/spinner keyframes', () => {
    expect(css).toContain('transform: scale(0.97)')
    expect(css).toContain('var(--bb-dur-150)')
    expect(css).toContain('@keyframes micro-shake')
    expect(css).toContain('translateX(3px)')
    expect(css).toContain('@keyframes micro-draw')
    expect(css).toContain('@keyframes micro-spin')
  })
  it('reduced-motion global kill-switch present', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toContain('animation-duration: .01ms !important')
    expect(css).toContain('transition-duration: .01ms !important')
  })
  it('RTL slide-in from right, LTR mirrored', () => {
    expect(css).toContain('@keyframes slide-in { from { transform: translateX(24px)')
    expect(css).toContain('[dir="ltr"] .slide-in')
    expect(css).toContain('translateX(-24px)')
  })
  it('haptic: vibrate(10) when available, silent fallback when absent', () => {
    const vib = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vib, configurable: true })
    haptic(10); expect(vib).toHaveBeenCalledWith(10)
    Object.defineProperty(navigator, 'vibrate', { value: undefined, configurable: true })
    expect(() => haptic(10)).not.toThrow() // interaction works without it
  })
  it('spinner + success check + shake render with semantic hooks', () => {
    const { container } = wrap(<><Spinner/><SuccessCheck/><Shake signal="خطأ"><p>تنبيه</p></Shake></>)
    expect(container.querySelector('.micro-spinner')).toBeTruthy()
    expect(container.querySelector('.micro-success-check')).toBeTruthy()
    expect(container.querySelector('.micro-shake')).toBeTruthy()
  })
  it('swipe row: action hidden until revealed, tap path intact', () => {
    const onAction = vi.fn()
    const { container } = wrap(<SwipeRow actionLabel="عرض" onAction={onAction}><p>صف طالب</p></SwipeRow>)
    expect(screen.getByText('صف طالب')).toBeTruthy()
    const action = container.querySelector('.swipe-row-action') as HTMLButtonElement
    expect(action.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(action)
    expect(onAction).toHaveBeenCalledOnce()
  })
  it('pull-to-refresh renders children + indicator region', () => {
    const { container } = wrap(<PullToRefresh onRefresh={vi.fn()}><p>قائمة</p></PullToRefresh>)
    expect(screen.getByText('قائمة')).toBeTruthy()
    expect(container.querySelector('.ptr-indicator')).toBeTruthy()
  })
})
