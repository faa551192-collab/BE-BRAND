// AuthProgress — تقدم الدخول: تسجيل الدخول والاسترداد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AuthProgressPreset: MotionPreset = {
  id: 'auth-progress', domain: 'auth', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الدخول', spring: { stiffness: 353, damping: 29, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'grow',
}

export function AuthProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="auth-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 353, damping: 29, mass: .9, delay: 0.01 }}>
      {showMark && <KeyRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
