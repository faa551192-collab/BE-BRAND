// SuccessPress — ضغطة النجاح: إتمام العمليات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SuccessPressPreset: MotionPreset = {
  id: 'success-press', domain: 'success', moment: 'press', kind: 'press',
  labelAr: 'ضغطة النجاح', spring: { stiffness: 345, damping: 17, mass: .9 },
  delay: 0.01, accent: '#1D6FF2', sound: 'press',
}

export function SuccessPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="success-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 345, damping: 17, mass: .9, delay: 0.01 }}>
      {showMark && <CircleCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
