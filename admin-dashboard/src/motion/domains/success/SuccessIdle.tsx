// SuccessIdle — خمول حي النجاح: إتمام العمليات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SuccessIdlePreset: MotionPreset = {
  id: 'success-idle', domain: 'success', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي النجاح', spring: { stiffness: 417, damping: 29, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function SuccessIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="success-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 417, damping: 29, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <CircleCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
