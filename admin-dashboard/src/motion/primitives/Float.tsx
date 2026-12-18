// Float — طفو هادئ. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const FloatPreset: MotionPreset = {
  id: 'primitives-float', domain: 'primitives', moment: 'rise', kind: 'rise',
  labelAr: 'طفو هادئ', spring: { stiffness: 446, damping: 28, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'rise',
}

export function Float({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-float" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 24, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 446, damping: 28, mass: .9, delay: 0.06 }}>
      {children}
    </m.div>
  )
}
