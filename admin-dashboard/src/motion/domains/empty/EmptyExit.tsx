// EmptyExit — خروج الفاضي: حالات الفراغ الأولى. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const EmptyExitPreset: MotionPreset = {
  id: 'empty-exit', domain: 'empty', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الفاضي', spring: { stiffness: 319, damping: 27, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'fall',
}

export function EmptyExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="empty-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 29, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 319, damping: 27, mass: .9, delay: 0.11 }}>
      {showMark && <Inbox aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
