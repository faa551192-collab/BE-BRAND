// AttendanceExit — خروج الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceExitPreset: MotionPreset = {
  id: 'attendance-exit', domain: 'attendance', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الحضور', spring: { stiffness: 330, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'fall',
}

export function AttendanceExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 30, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 330, damping: 30, mass: .9, delay: 0.02 }}>
      {showMark && <ClipboardCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
