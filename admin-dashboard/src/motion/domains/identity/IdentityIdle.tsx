// IdentityIdle — خمول حي الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityIdlePreset: MotionPreset = {
  id: 'identity-idle', domain: 'identity', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الهوية', spring: { stiffness: 366, damping: 18, mass: .9 },
  delay: 0.10, accent: '#1D6FF2', sound: 'breathe',
}

export function IdentityIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 366, damping: 18, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 1.8 }}>
      {showMark && <Palette aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
