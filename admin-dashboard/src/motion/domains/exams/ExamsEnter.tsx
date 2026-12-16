// ExamsEnter — دخول الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsEnterPreset: MotionPreset = {
  id: 'exams-enter', domain: 'exams', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الامتحانات', spring: { stiffness: 325, damping: 17, mass: .9 },
  delay: 0.09, accent: '#1D6FF2', sound: 'rise',
}

export function ExamsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 25, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 325, damping: 17, mass: .9, delay: 0.09 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
