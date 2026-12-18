// CalendarEnter — دخول التقويم: المواعيد والحصص. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const CalendarEnterPreset: MotionPreset = {
  id: 'calendar-enter', domain: 'calendar', moment: 'enter', kind: 'rise',
  labelAr: 'دخول التقويم', spring: { stiffness: 391, damping: 31, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'rise',
}

export function CalendarEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="calendar-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 11, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 391, damping: 31, mass: .9, delay: 0.11 }}>
      {showMark && <CalendarDays aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
