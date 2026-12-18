// Spin — دوران بطيء. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SpinPreset: MotionPreset = {
  id: 'primitives-spin', domain: 'primitives', moment: 'sweep', kind: 'sweep',
  labelAr: 'دوران بطيء', spring: { stiffness: 284, damping: 31, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function Spin({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-spin" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 22 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 284, damping: 31, mass: .9, delay: 0.04 }}>
      {children}
    </m.div>
  )
}
