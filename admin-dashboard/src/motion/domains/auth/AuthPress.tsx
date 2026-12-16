// AuthPress — ضغطة الدخول: تسجيل الدخول والاسترداد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AuthPressPreset: MotionPreset = {
  id: 'auth-press', domain: 'auth', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الدخول', spring: { stiffness: 221, damping: 29, mass: .9 },
  delay: 0.09, accent: '#1D6FF2', sound: 'press',
}

export function AuthPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="auth-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 221, damping: 29, mass: .9, delay: 0.09 }}>
      {showMark && <KeyRound aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
