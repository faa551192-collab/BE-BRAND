// HomeworkIdle — خمول حي الواجب: تسليم وتصحيح الواجب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeworkIdlePreset: MotionPreset = {
  id: 'homework-idle', domain: 'homework', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الواجب', spring: { stiffness: 257, damping: 29, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function HomeworkIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="homework-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 257, damping: 29, mass: .9, delay: 0.05, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <NotebookPen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
