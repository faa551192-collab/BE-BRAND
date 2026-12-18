// Shake — اهتزاز خطأ. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ShakePreset: MotionPreset = {
  id: 'primitives-shake', domain: 'primitives', moment: 'grow', kind: 'grow',
  labelAr: 'اهتزاز خطأ', spring: { stiffness: 447, damping: 29, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'grow',
}

export function Shake({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-shake" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 447, damping: 29, mass: .9, delay: 0.07 }}>
      {children}
    </m.div>
  )
}
