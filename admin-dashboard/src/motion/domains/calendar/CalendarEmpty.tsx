// CalendarEmpty — فاضي التقويم: المواعيد والحصص. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const CalendarEmptyPreset: MotionPreset = {
  id: 'calendar-empty', domain: 'calendar', moment: 'empty', kind: 'float',
  labelAr: 'فاضي التقويم', spring: { stiffness: 233, damping: 29, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'float',
}

export function CalendarEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="calendar-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 17 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 233, damping: 29, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.5 }}>
      {showMark && <CalendarDays aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
