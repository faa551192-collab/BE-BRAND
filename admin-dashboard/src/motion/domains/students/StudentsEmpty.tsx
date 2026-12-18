// StudentsEmpty — فاضي الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsEmptyPreset: MotionPreset = {
  id: 'students-empty', domain: 'students', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الطلاب', spring: { stiffness: 427, damping: 27, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'float',
}

export function StudentsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 29 }}
      animate={{ opacity: 1, y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 427, damping: 27, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 1.9 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
