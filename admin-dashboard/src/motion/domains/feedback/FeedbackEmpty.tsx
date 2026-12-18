// FeedbackEmpty — فاضي رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackEmptyPreset: MotionPreset = {
  id: 'feedback-empty', domain: 'feedback', moment: 'empty', kind: 'float',
  labelAr: 'فاضي رد الفعل', spring: { stiffness: 265, damping: 17, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'float',
}

export function FeedbackEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 31 }}
      animate={{ opacity: 1, y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 265, damping: 17, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 1.7 }}>
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
