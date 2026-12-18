// StudentsExit — خروج الطلاب: قائمة الطلاب وحالتهم. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { GraduationCap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const StudentsExitPreset: MotionPreset = {
  id: 'students-exit', domain: 'students', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الطلاب', spring: { stiffness: 347, damping: 23, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'fall',
}

export function StudentsExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="students-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 21, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 347, damping: 23, mass: .9, delay: 0.07 }}>
      {showMark && <GraduationCap aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
