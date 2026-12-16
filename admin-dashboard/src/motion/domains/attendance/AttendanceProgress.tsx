// AttendanceProgress — تقدم الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceProgressPreset: MotionPreset = {
  id: 'attendance-progress', domain: 'attendance', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الحضور', spring: { stiffness: 455, damping: 23, mass: .9 },
  delay: 0.07, accent: '#1D6FF2', sound: 'grow',
}

export function AttendanceProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 455, damping: 23, mass: .9, delay: 0.07 }}>
      {showMark && <ClipboardCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
