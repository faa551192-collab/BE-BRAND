// AssistantEnter — دخول المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantEnterPreset: MotionPreset = {
  id: 'assistant-enter', domain: 'assistant', moment: 'enter', kind: 'rise',
  labelAr: 'دخول المساعد', spring: { stiffness: 233, damping: 29, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'rise',
}

export function AssistantEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 13, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 233, damping: 29, mass: .9, delay: 0.09 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
