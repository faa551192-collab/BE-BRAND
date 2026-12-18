// Scale — تكبير من المركز. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ScalePreset: MotionPreset = {
  id: 'primitives-scale', domain: 'primitives', moment: 'pop', kind: 'pop',
  labelAr: 'تكبير من المركز', spring: { stiffness: 410, damping: 22, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'pop',
}

export function Scale({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-scale" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scale: .6, rotate: -6 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 410, damping: 22, mass: .9, delay: 0.00 }}>
      {children}
    </m.div>
  )
}
