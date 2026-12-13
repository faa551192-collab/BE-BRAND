import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AnimatedValue, Skeleton, SuccessCheck } from '../components/ui'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
const css = readFileSync('src/index.css', 'utf8')

describe('motion system', () => {
  it('count-up lands on the exact formatted value', async () => {
    render(<AnimatedValue value="9,500 ج.م" />)
    await waitFor(() => expect(screen.getByText(/9,500/)).toBeTruthy(), { timeout: 2000 })
  })
  it('non-numeric values render as-is', () => {
    render(<AnimatedValue value="—" />)
    expect(screen.getByText('—')).toBeTruthy()
  })
  it('skeleton uses shimmer, success check draws', () => {
    const { container } = render(<><Skeleton /><SuccessCheck /></>)
    expect(container.querySelector('.bb-skeleton')).toBeTruthy()
    expect(container.querySelector('.bb-success-check')).toBeTruthy()
  })
  it('css: press, stagger, progress, toast, reduced-motion', () => {
    for (const token of ['.ui-button:active', '.page-enter>*', 'progress-in', 'toast-in', 'shimmer', 'prefers-reduced-motion', 'transform:scale(.96)'])
      expect(css).toContain(token)
  })
  it('medium density keeps 48px touch floors', () => {
    for (const token of ['html{font-size:15px}', '.min-h-12{min-height:48px}', '.text-2xl{font-size:1.35rem'])
      expect(css).toContain(token)
  })
})
