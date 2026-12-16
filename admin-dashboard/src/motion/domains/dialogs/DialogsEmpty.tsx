// DialogsEmpty — فاضي النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsEmptyPreset: MotionPreset = {
  id: 'dialogs-empty', domain: 'dialogs', moment: 'empty', kind: 'float',
  labelAr: 'فاضي النوافذ', spring: { stiffness: 297, damping: 17, mass: .9 },
  delay: 0.01, accent: '#1D6FF2', sound: 'float',
}

export function DialogsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 11 }}
      animate={{ opacity: 1, y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 297, damping: 17, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
