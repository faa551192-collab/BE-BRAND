// FeedbackSuccess — نجاح رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackSuccessPreset: MotionPreset = {
  id: 'feedback-success', domain: 'feedback', moment: 'success', kind: 'pop',
  labelAr: 'نجاح رد الفعل', spring: { stiffness: 346, damping: 22, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pop',
}

export function FeedbackSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -4 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 346, damping: 22, mass: .9, delay: 0.02 }}>
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
