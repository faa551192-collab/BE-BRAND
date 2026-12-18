// StudentsSuccess — نجاح الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsSuccessPreset: MotionPreset = {
  id: 'students-success', domain: 'students', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الطلاب', spring: { stiffness: 458, damping: 26, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'pop',
}

export function StudentsSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -7 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 458, damping: 26, mass: .9, delay: 0.06 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
