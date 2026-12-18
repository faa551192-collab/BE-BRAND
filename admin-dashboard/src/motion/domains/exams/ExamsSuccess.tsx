// ExamsSuccess — نجاح الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsSuccessPreset: MotionPreset = {
  id: 'exams-success', domain: 'exams', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الامتحانات', spring: { stiffness: 434, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pop',
}

export function ExamsSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -6 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 434, damping: 30, mass: .9, delay: 0.02 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
