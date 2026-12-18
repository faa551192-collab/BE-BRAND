// ExamsIdle — خمول حي الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsIdlePreset: MotionPreset = {
  id: 'exams-idle', domain: 'exams', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الامتحانات', spring: { stiffness: 302, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function ExamsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 302, damping: 18, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 1.4 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
