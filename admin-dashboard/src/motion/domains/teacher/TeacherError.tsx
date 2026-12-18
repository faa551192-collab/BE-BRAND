// TeacherError — خطأ المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherErrorPreset: MotionPreset = {
  id: 'teacher-error', domain: 'teacher', moment: 'error', kind: 'shake',
  labelAr: 'خطأ المدرس', spring: { stiffness: 229, damping: 25, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'shake',
}

export function TeacherError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -12, 12, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 229, damping: 25, mass: .9, delay: 0.05 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
