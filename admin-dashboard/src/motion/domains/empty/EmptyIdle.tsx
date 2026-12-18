// EmptyIdle — خمول حي الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyIdlePreset: MotionPreset = {
  id: 'empty-idle', domain: 'empty', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الفاضي', spring: { stiffness: 431, damping: 31, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function EmptyIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 431, damping: 31, mass: .9, delay: 0.07, repeat: Infinity, repeatDelay: 2.3 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
