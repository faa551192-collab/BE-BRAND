// CalendarExit — خروج التقويم: المواعيد والحصص. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const CalendarExitPreset: MotionPreset = {
  id: 'calendar-exit', domain: 'calendar', moment: 'exit', kind: 'fall',
  labelAr: 'خروج التقويم', spring: { stiffness: 295, damping: 23, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'fall',
}

export function CalendarExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="calendar-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 27, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 295, damping: 23, mass: .9, delay: 0.07 }}>
      {showMark && <CalendarDays aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
