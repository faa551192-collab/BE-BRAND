// DialogsError — خطأ النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsErrorPreset: MotionPreset = {
  id: 'dialogs-error', domain: 'dialogs', moment: 'error', kind: 'shake',
  labelAr: 'خطأ النوافذ', spring: { stiffness: 444, damping: 28, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'shake',
}

export function DialogsError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -13, 13, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 444, damping: 28, mass: .9, delay: 0.08 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
