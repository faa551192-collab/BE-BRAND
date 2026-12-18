// LessonsIdle — خمول حي الدروس: الدروس والفيديو. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { PlayCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LessonsIdlePreset: MotionPreset = {
  id: 'lessons-idle', domain: 'lessons', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الدروس', spring: { stiffness: 409, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function LessonsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lessons-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 409, damping: 21, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.1 }}>
      {showMark && <PlayCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
