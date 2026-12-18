// AttendanceIdle — خمول حي الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceIdlePreset: MotionPreset = {
  id: 'attendance-idle', domain: 'attendance', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الحضور', spring: { stiffness: 329, damping: 25, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function AttendanceIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 329, damping: 25, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.1 }}>
      {showMark && <ClipboardCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
