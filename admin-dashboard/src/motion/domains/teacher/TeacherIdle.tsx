// TeacherIdle — خمول حي المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherIdlePreset: MotionPreset = {
  id: 'teacher-idle', domain: 'teacher', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي المدرس', spring: { stiffness: 223, damping: 27, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function TeacherIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 223, damping: 27, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 1.5 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
