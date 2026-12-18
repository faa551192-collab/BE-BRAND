// Fade — ظهور ناعم. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const FadePreset: MotionPreset = {
  id: 'primitives-fade', domain: 'primitives', moment: 'rise', kind: 'rise',
  labelAr: 'ظهور ناعم', spring: { stiffness: 363, damping: 20, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'rise',
}

export function Fade({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-fade" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 21, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 363, damping: 20, mass: .9, delay: 0.03 }}>
      {children}
    </m.div>
  )
}
