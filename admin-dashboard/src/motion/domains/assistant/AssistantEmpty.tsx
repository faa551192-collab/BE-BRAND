// AssistantEmpty — فاضي المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantEmptyPreset: MotionPreset = {
  id: 'assistant-empty', domain: 'assistant', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المساعد', spring: { stiffness: 318, damping: 26, mass: .9 },
  delay: 0.10, accent: '#1D6FF2', sound: 'float',
}

export function AssistantEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 26 }}
      animate={{ opacity: 1, y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 318, damping: 26, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 3.0 }}>
      {showMark && <HandHelping aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
