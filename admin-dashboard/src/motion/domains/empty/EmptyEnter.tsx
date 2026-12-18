// EmptyEnter — دخول الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyEnterPreset: MotionPreset = {
  id: 'empty-enter', domain: 'empty', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الفاضي', spring: { stiffness: 312, damping: 24, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'rise',
}

export function EmptyEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 24, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 312, damping: 24, mass: .9, delay: 0.00 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
