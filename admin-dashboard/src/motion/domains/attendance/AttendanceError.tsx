// AttendanceError — خطأ الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceErrorPreset: MotionPreset = {
  id: 'attendance-error', domain: 'attendance', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الحضور', spring: { stiffness: 358, damping: 26, mass: .9 },
  delay: 0.10, accent: '#1D6FF2', sound: 'shake',
}

export function AttendanceError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -11, 11, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 358, damping: 26, mass: .9, delay: 0.10 }}>
      {showMark && <ClipboardCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
