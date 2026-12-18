// EmptyError — خطأ الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyErrorPreset: MotionPreset = {
  id: 'empty-error', domain: 'empty', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الفاضي', spring: { stiffness: 270, damping: 18, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'shake',
}

export function EmptyError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -7, 7, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 270, damping: 18, mass: .9, delay: 0.10 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
