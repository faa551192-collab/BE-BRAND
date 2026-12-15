// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CountUp, HairRow, Ring, V7Cta, WeekSegments } from '../components/v7'

const css = readFileSync('src/index.css', 'utf8') as string
const layout = readFileSync('src/components/Layout.tsx', 'utf8') as string

describe('v7 design system (owner-approved Dec 15)', () => {
  it('old shape is gone: no depth ambient, no mascot, flat cards', () => {
    expect(layout).not.toContain('DepthAmbient')
    expect(layout).not.toContain('DepthMascot')
    expect(css).toContain('--v7-ink:#111111')
    expect(css).toContain('box-shadow:none!important')
  })

  it('quiet text dock with a dot, 52px targets', () => {
    expect(css).toContain('.bb-dock a.bb-nav-active::after')
    expect(css).toContain('min-height:52px')
  })

  it('role worlds stay distinct and stable', () => {
    expect(css).toContain('.role-id-parent{background:var(--v7-cream)}')
    expect(css).toContain('.role-id-student,.role-id-admin{background:#0d0d0f}')
    expect(css).toContain('.role-id-teacher .bb-hero{background:var(--v7-grn)!important}')
  })

  it('hero atoms render final values (reduced-motion safe)', () => {
    render(
      <div>
        <CountUp value={48250} />
        <HairRow title="طلاب نشطين" end={<span>248</span>} />
        <Ring pct={92} label="نسبة الحضور" />
        <WeekSegments done={5} />
        <V7Cta>كمّل المهمة</V7Cta>
      </div>,
    )
    expect(screen.getByText('طلاب نشطين')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'كمّل المهمة' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /نسبة الحضور 92%/ })).toBeInTheDocument()
  })
})
