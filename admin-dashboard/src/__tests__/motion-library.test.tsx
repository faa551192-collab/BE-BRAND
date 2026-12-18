// حارس مكتبة الحركة: عدد حقيقي، تفرد، رموز DNA فقط، وكل preset سليم.
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { MOTION_REGISTRY, MOTION_COUNT, motionByDomain } from '../motion/registry'
import { AttendanceSuccess } from '../motion/domains/attendance/AttendanceSuccess'
import { FinanceHighlight } from '../motion/domains/finance/FinanceHighlight'
import { Marker } from '../motion/highlighters/Marker'

describe('motion library', () => {
  it('has 400+ real presets', () => {
    expect(MOTION_COUNT).toBeGreaterThanOrEqual(400)
  })
  it('every preset id is unique', () => {
    expect(new Set(MOTION_REGISTRY.map(p => p.id)).size).toBe(MOTION_COUNT)
  })
  it('every domain has its 10 function moments', () => {
    for (const d of ['home','attendance','exams','finance','leaderboard','payment','qr'])
      expect(motionByDomain(d)).toHaveLength(10)
  })
  it('accent is the per-world DNA motion token only', () => {
    for (const p of MOTION_REGISTRY) expect(p.accent).toBe('var(--motion-accent)')
  })
  it('springs are damped and delays bounded (cheap-phone safe)', () => {
    for (const p of MOTION_REGISTRY) {
      expect(p.spring.damping).toBeGreaterThanOrEqual(14)
      expect(p.spring.stiffness).toBeLessThanOrEqual(520)
      expect(p.delay).toBeLessThanOrEqual(0.12)
      expect(p.labelAr.length).toBeGreaterThan(3)
    }
  })
  it('components render children with data-motion', () => {
    const { container } = render(<>
      <AttendanceSuccess>حاضر</AttendanceSuccess>
      <FinanceHighlight>250 ج.م</FinanceHighlight>
      <Marker>سر التقفيل</Marker>
    </>)
    expect(container.querySelector('[data-motion="attendance-success"]')).toBeTruthy()
    expect(container.querySelector('[data-motion="finance-highlight"]')).toBeTruthy()
    expect(container.querySelector('[data-motion="highlighters-marker"]')).toBeTruthy()
    expect(container.textContent).toContain('حاضر')
  })
})
