// Pop — قفزة ظهور. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const PopPreset: MotionPreset = {
  id: 'primitives-pop', domain: 'primitives', moment: 'shake', kind: 'shake',
  labelAr: 'قفزة ظهور', spring: { stiffness: 223, damping: 30, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'shake',
}

export function Pop({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-pop" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -10, 10, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 223, damping: 30, mass: .9, delay: 0.03 }}>
      {children}
    </m.div>
  )
}
