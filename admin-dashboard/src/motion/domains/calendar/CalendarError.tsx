// CalendarError — خطأ التقويم: المواعيد والحصص. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const CalendarErrorPreset: MotionPreset = {
  id: 'calendar-error', domain: 'calendar', moment: 'error', kind: 'shake',
  labelAr: 'خطأ التقويم', spring: { stiffness: 365, damping: 29, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'shake',
}

export function CalendarError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="calendar-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -7, 7, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 365, damping: 29, mass: .9, delay: 0.09 }}>
      {showMark && <CalendarDays aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
