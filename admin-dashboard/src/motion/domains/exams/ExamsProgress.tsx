// ExamsProgress — تقدم الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsProgressPreset: MotionPreset = {
  id: 'exams-progress', domain: 'exams', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الامتحانات', spring: { stiffness: 380, damping: 16, mass: .9 },
  delay: 0.04, accent: '#1D6FF2', sound: 'grow',
}

export function ExamsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 380, damping: 16, mass: .9, delay: 0.04 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
