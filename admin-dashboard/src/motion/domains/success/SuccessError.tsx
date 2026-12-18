// SuccessError — خطأ النجاح: إتمام العمليات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SuccessErrorPreset: MotionPreset = {
  id: 'success-error', domain: 'success', moment: 'error', kind: 'shake',
  labelAr: 'خطأ النجاح', spring: { stiffness: 280, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'shake',
}

export function SuccessError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="success-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -8, 8, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 280, damping: 20, mass: .9, delay: 0.08 }}>
      {showMark && <CircleCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
