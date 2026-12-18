// Tilt — ميل ثلاثي خفيف. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const TiltPreset: MotionPreset = {
  id: 'primitives-tilt', domain: 'primitives', moment: 'breathe', kind: 'breathe',
  labelAr: 'ميل ثلاثي خفيف', spring: { stiffness: 371, damping: 28, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function Tilt({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-tilt" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 371, damping: 28, mass: .9, delay: 0.01, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
