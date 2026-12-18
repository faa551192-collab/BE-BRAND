// FeedbackLoading — تحميل رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackLoadingPreset: MotionPreset = {
  id: 'feedback-loading', domain: 'feedback', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل رد الفعل', spring: { stiffness: 435, damping: 19, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function FeedbackLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 435, damping: 19, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 2.7 }}>
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
