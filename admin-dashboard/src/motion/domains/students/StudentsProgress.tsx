// StudentsProgress — تقدم الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsProgressPreset: MotionPreset = {
  id: 'students-progress', domain: 'students', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الطلاب', spring: { stiffness: 378, damping: 18, mass: .9 },
  delay: 0.06, accent: '#1D6FF2', sound: 'grow',
}

export function StudentsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 378, damping: 18, mass: .9, delay: 0.06 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
