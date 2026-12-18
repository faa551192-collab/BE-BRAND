// LessonsEmpty — فاضي الدروس: الدروس والفيديو. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { PlayCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LessonsEmptyPreset: MotionPreset = {
  id: 'lessons-empty', domain: 'lessons', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الدروس', spring: { stiffness: 277, damping: 29, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'float',
}

export function LessonsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lessons-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 27 }}
      animate={{ opacity: 1, y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 277, damping: 29, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <PlayCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
