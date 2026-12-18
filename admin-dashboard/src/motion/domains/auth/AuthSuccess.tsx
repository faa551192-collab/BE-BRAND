// AuthSuccess — نجاح الدخول: تسجيل الدخول والاسترداد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AuthSuccessPreset: MotionPreset = {
  id: 'auth-success', domain: 'auth', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الدخول', spring: { stiffness: 244, damping: 24, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'pop',
}

export function AuthSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="auth-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -5 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 244, damping: 24, mass: .9, delay: 0.00 }}>
      {showMark && <KeyRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
