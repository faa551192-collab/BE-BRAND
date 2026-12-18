// DialogsLoading — تحميل النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsLoadingPreset: MotionPreset = {
  id: 'dialogs-loading', domain: 'dialogs', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل النوافذ', spring: { stiffness: 231, damping: 31, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function DialogsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 231, damping: 31, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 2.3 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
