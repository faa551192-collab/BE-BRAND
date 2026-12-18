// ToastIn — توست يصعد ويختفي. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ToastInPreset: MotionPreset = {
  id: 'transitions-toastin', domain: 'transitions', moment: 'grow', kind: 'grow',
  labelAr: 'توست يصعد ويختفي', spring: { stiffness: 401, damping: 28, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'grow',
}

export function ToastIn({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-toastin" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 401, damping: 28, mass: .9, delay: 0.01 }}>
      {children}
    </m.div>
  )
}
