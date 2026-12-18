// Shimmer — لمعة تحميل. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ShimmerPreset: MotionPreset = {
  id: 'primitives-shimmer', domain: 'primitives', moment: 'pop', kind: 'pop',
  labelAr: 'لمعة تحميل', spring: { stiffness: 246, damping: 23, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'pop',
}

export function Shimmer({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-shimmer" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scale: .6, rotate: -6 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 246, damping: 23, mass: .9, delay: 0.06 }}>
      {children}
    </m.div>
  )
}
