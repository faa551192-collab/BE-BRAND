// DialogsIdle — خمول حي النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsIdlePreset: MotionPreset = {
  id: 'dialogs-idle', domain: 'dialogs', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي النوافذ', spring: { stiffness: 238, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function DialogsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 238, damping: 18, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 3.0 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
