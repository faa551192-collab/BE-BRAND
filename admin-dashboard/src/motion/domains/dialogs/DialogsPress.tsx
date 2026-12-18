// DialogsPress — ضغطة النوافذ: التأكيد والحذف والاختيار. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const DialogsPressPreset: MotionPreset = {
  id: 'dialogs-press', domain: 'dialogs', moment: 'press', kind: 'press',
  labelAr: 'ضغطة النوافذ', spring: { stiffness: 206, damping: 30, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'press',
}

export function DialogsPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="dialogs-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 206, damping: 30, mass: .9, delay: 0.06 }}>
      {showMark && <MessageSquare aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
