// FeedbackError — خطأ رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackErrorPreset: MotionPreset = {
  id: 'feedback-error', domain: 'feedback', moment: 'error', kind: 'shake',
  labelAr: 'خطأ رد الفعل', spring: { stiffness: 212, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'shake',
}

export function FeedbackError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -12, 12, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 212, damping: 20, mass: .9, delay: 0.08 }}>
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
