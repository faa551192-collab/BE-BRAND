// StudentsLoading — تحميل الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsLoadingPreset: MotionPreset = {
  id: 'students-loading', domain: 'students', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الطلاب', spring: { stiffness: 246, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function StudentsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 246, damping: 18, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 1.8 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
