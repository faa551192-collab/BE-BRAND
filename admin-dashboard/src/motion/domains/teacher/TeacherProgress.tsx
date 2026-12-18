// TeacherProgress — تقدم المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherProgressPreset: MotionPreset = {
  id: 'teacher-progress', domain: 'teacher', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم المدرس', spring: { stiffness: 443, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'grow',
}

export function TeacherProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 443, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
