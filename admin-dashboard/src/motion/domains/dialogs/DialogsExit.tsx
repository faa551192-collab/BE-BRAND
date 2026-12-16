// DialogsExit — خروج النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsExitPreset: MotionPreset = {
  id: 'dialogs-exit', domain: 'dialogs', moment: 'exit', kind: 'fall',
  labelAr: 'خروج النوافذ', spring: { stiffness: 253, damping: 25, mass: .9 },
  delay: 0.01, accent: '#1D6FF2', sound: 'fall',
}

export function DialogsExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 29, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 253, damping: 25, mass: .9, delay: 0.01 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
