// SuccessEnter — دخول النجاح: إتمام العمليات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SuccessEnterPreset: MotionPreset = {
  id: 'success-enter', domain: 'success', moment: 'enter', kind: 'rise',
  labelAr: 'دخول النجاح', spring: { stiffness: 429, damping: 21, mass: .9 },
  delay: 0.05, accent: '#1D6FF2', sound: 'rise',
}

export function SuccessEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="success-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 31, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 429, damping: 21, mass: .9, delay: 0.05 }}>
      {showMark && <CircleCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
