// CalendarLoading — تحميل التقويم: المواعيد والحصص. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const CalendarLoadingPreset: MotionPreset = {
  id: 'calendar-loading', domain: 'calendar', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل التقويم', spring: { stiffness: 324, damping: 16, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function CalendarLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="calendar-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 324, damping: 16, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <CalendarDays aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
