// FeedbackHighlight — هايلايتر رد الفعل: التوست والرسائل الفورية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FeedbackHighlightPreset: MotionPreset = {
  id: 'feedback-highlight', domain: 'feedback', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر رد الفعل', spring: { stiffness: 203, damping: 19, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function FeedbackHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="feedback-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 15 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 203, damping: 19, mass: .9, delay: 0.11 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: 'var(--motion-tint)' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.19, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <Sparkles aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
