// LessonsEnter — دخول الدروس: الدروس والفيديو. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { PlayCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LessonsEnterPreset: MotionPreset = {
  id: 'lessons-enter', domain: 'lessons', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الدروس', spring: { stiffness: 351, damping: 27, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'rise',
}

export function LessonsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lessons-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 15, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 351, damping: 27, mass: .9, delay: 0.11 }}>
      {showMark && <PlayCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
