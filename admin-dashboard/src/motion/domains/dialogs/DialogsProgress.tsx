// DialogsProgress — تقدم النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsProgressPreset: MotionPreset = {
  id: 'dialogs-progress', domain: 'dialogs', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم النوافذ', spring: { stiffness: 215, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'grow',
}

export function DialogsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 215, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
