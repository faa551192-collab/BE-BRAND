// Ripple — موجة لمس. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const RipplePreset: MotionPreset = {
  id: 'primitives-ripple', domain: 'primitives', moment: 'breathe', kind: 'breathe',
  labelAr: 'موجة لمس', spring: { stiffness: 227, damping: 19, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function Ripple({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-ripple" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 227, damping: 19, mass: .9, delay: 0.07, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
