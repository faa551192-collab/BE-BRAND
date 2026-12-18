// EmptyEmpty — فاضي الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyEmptyPreset: MotionPreset = {
  id: 'empty-empty', domain: 'empty', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الفاضي', spring: { stiffness: 334, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'float',
}

export function EmptyEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 334, damping: 18, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
