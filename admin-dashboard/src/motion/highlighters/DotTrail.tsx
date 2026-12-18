// DotTrail — نقط تتبع الحركة. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const DotTrailPreset: MotionPreset = {
  id: 'highlighters-dottrail', domain: 'highlighters', moment: 'grow', kind: 'grow',
  labelAr: 'نقط تتبع الحركة', spring: { stiffness: 227, damping: 19, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'grow',
}

export function DotTrail({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-dottrail" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 227, damping: 19, mass: .9, delay: 0.07 }}>
      {children}
    </m.div>
  )
}
