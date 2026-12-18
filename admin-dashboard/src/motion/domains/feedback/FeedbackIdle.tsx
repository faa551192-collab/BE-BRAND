// FeedbackIdle — خمول حي رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackIdlePreset: MotionPreset = {
  id: 'feedback-idle', domain: 'feedback', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي رد الفعل', spring: { stiffness: 429, damping: 25, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function FeedbackIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 429, damping: 25, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.1 }}>
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
