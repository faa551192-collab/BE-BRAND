// AssistantIdle — خمول حي المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantIdlePreset: MotionPreset = {
  id: 'assistant-idle', domain: 'assistant', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي المساعد', spring: { stiffness: 417, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function AssistantIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 417, damping: 21, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
