// StudentsEnter — دخول الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsEnterPreset: MotionPreset = {
  id: 'students-enter', domain: 'students', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الطلاب', spring: { stiffness: 226, damping: 26, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'rise',
}

export function StudentsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 18, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 226, damping: 26, mass: .9, delay: 0.10 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
