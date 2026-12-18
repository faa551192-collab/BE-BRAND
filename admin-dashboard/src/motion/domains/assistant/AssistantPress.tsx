// AssistantPress — ضغطة المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantPressPreset: MotionPreset = {
  id: 'assistant-press', domain: 'assistant', moment: 'press', kind: 'press',
  labelAr: 'ضغطة المساعد', spring: { stiffness: 391, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'press',
}

export function AssistantPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 391, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
