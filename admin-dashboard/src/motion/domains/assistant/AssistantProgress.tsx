// AssistantProgress — تقدم المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantProgressPreset: MotionPreset = {
  id: 'assistant-progress', domain: 'assistant', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم المساعد', spring: { stiffness: 448, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'grow',
}

export function AssistantProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 448, damping: 20, mass: .9, delay: 0.08 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
