// DialogsSuccess — نجاح النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsSuccessPreset: MotionPreset = {
  id: 'dialogs-success', domain: 'dialogs', moment: 'success', kind: 'pop',
  labelAr: 'نجاح النوافذ', spring: { stiffness: 239, damping: 19, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pop',
}

export function DialogsSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -8 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 239, damping: 19, mass: .9, delay: 0.03 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
