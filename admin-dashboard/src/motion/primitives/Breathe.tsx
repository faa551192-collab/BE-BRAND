// Breathe — تنفس خمول. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const BreathePreset: MotionPreset = {
  id: 'primitives-breathe', domain: 'primitives', moment: 'fall', kind: 'fall',
  labelAr: 'تنفس خمول', spring: { stiffness: 362, damping: 19, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'fall',
}

export function Breathe({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-breathe" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 20, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 362, damping: 19, mass: .9, delay: 0.02 }}>
      {children}
    </m.div>
  )
}
