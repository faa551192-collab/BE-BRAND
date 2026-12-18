// ExamsEmpty — فاضي الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsEmptyPreset: MotionPreset = {
  id: 'exams-empty', domain: 'exams', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الامتحانات', spring: { stiffness: 435, damping: 31, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'float',
}

export function ExamsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 21 }}
      animate={{ opacity: 1, y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 435, damping: 31, mass: .9, delay: 0.07, repeat: Infinity, repeatDelay: 2.7 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
