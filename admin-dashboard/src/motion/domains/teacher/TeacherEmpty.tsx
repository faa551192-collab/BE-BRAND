// TeacherEmpty — فاضي المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherEmptyPreset: MotionPreset = {
  id: 'teacher-empty', domain: 'teacher', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المدرس', spring: { stiffness: 203, damping: 31, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'float',
}

export function TeacherEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 19 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 203, damping: 31, mass: .9, delay: 0.07, repeat: Infinity, repeatDelay: 1.5 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
