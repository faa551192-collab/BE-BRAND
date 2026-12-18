// EmptyLoading — تحميل الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyLoadingPreset: MotionPreset = {
  id: 'empty-loading', domain: 'empty', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الفاضي', spring: { stiffness: 345, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function EmptyLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 345, damping: 21, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 1.7 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
