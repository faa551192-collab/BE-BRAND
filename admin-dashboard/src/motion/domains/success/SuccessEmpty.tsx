// SuccessEmpty — فاضي النجاح: إتمام العمليات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SuccessEmptyPreset: MotionPreset = {
  id: 'success-empty', domain: 'success', moment: 'empty', kind: 'float',
  labelAr: 'فاضي النجاح', spring: { stiffness: 294, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'float',
}

export function SuccessEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="success-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 294, damping: 18, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <CircleCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
