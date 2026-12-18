// StudentsIdle — خمول حي الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsIdlePreset: MotionPreset = {
  id: 'students-idle', domain: 'students', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الطلاب', spring: { stiffness: 336, damping: 28, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function StudentsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 336, damping: 28, mass: .9, delay: 0.00, repeat: Infinity, repeatDelay: 2.8 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
