// IdentitySuccess — نجاح الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentitySuccessPreset: MotionPreset = {
  id: 'identity-success', domain: 'identity', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الهوية', spring: { stiffness: 284, damping: 24, mass: .9 },
  delay: 0.04, accent: '#1D6FF2', sound: 'pop',
}

export function IdentitySuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -6 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 284, damping: 24, mass: .9, delay: 0.04 }}>
      {showMark && <Palette aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
