// TeacherPress — ضغطة المدرس: حصص المدرس وطلابه. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Presentation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const TeacherPressPreset: MotionPreset = {
  id: 'teacher-press', domain: 'teacher', moment: 'press', kind: 'press',
  labelAr: 'ضغطة المدرس', spring: { stiffness: 209, damping: 17, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'press',
}

export function TeacherPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="teacher-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 209, damping: 17, mass: .9, delay: 0.01 }}>
      {showMark && <Presentation aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
