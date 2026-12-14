import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ChampionEntrance } from '../components/ChampionEntrance'

describe('ChampionEntrance', () => {
  it('shows hero name above with title and points, accessible label', () => {
    render(<ChampionEntrance name="Ahmed Hassan" title="بطل الأسبوع" pointsLabel="26 نقطة" />)
    const stage = screen.getByTestId('champion-entrance')
    expect(stage).toHaveAttribute('aria-label', 'بطل الأسبوع: Ahmed Hassan · 26 نقطة')
    expect(stage.textContent).toContain('Ahmed Hassan')
    expect(stage.textContent).toContain('بطل الأسبوع')
    expect(stage.querySelector('svg')).not.toBeNull()
  })
})
