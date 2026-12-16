// AuthEmpty — فاضي الدخول: تسجيل الدخول والاسترداد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AuthEmptyPreset: MotionPreset = {
  id: 'auth-empty', domain: 'auth', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الدخول', spring: { stiffness: 210, damping: 26, mass: .9 },
  delay: 0.10, accent: '#1D6FF2', sound: 'float',
}

export function AuthEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="auth-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 210, damping: 26, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <KeyRound aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
