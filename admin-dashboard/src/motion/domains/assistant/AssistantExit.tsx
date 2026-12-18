// AssistantExit — خروج المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantExitPreset: MotionPreset = {
  id: 'assistant-exit', domain: 'assistant', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المساعد', spring: { stiffness: 237, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'fall',
}

export function AssistantExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 21, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 237, damping: 21, mass: .9, delay: 0.09 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
