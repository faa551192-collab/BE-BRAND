// AttendanceEnter — دخول الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceEnterPreset: MotionPreset = {
  id: 'attendance-enter', domain: 'attendance', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الحضور', spring: { stiffness: 346, damping: 18, mass: .9 },
  delay: 0.06, accent: '#1D6FF2', sound: 'rise',
}

export function AttendanceEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 30, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 346, damping: 18, mass: .9, delay: 0.06 }}>
      {showMark && <ClipboardCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
