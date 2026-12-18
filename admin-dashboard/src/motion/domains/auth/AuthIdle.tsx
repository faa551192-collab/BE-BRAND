// AuthIdle — خمول حي الدخول: تسجيل الدخول والاسترداد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AuthIdlePreset: MotionPreset = {
  id: 'auth-idle', domain: 'auth', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الدخول', spring: { stiffness: 452, damping: 24, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function AuthIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="auth-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 452, damping: 24, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 2.4 }}>
      {showMark && <KeyRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
