// AssistantLoading — تحميل المساعد: مهام المساعد اليومية. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HandHelping } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AssistantLoadingPreset: MotionPreset = {
  id: 'assistant-loading', domain: 'assistant', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل المساعد', spring: { stiffness: 259, damping: 31, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function AssistantLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="assistant-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 259, damping: 31, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 3.1 }}>
      {showMark && <HandHelping aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
