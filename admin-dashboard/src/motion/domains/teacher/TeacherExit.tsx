// TeacherExit — خروج المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherExitPreset: MotionPreset = {
  id: 'teacher-exit', domain: 'teacher', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المدرس', spring: { stiffness: 437, damping: 29, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'fall',
}

export function TeacherExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 15, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 437, damping: 29, mass: .9, delay: 0.01 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
