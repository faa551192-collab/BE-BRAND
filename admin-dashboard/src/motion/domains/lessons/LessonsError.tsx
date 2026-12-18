// LessonsError — خطأ الدروس: الدروس والفيديو. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { PlayCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LessonsErrorPreset: MotionPreset = {
  id: 'lessons-error', domain: 'lessons', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الدروس', spring: { stiffness: 399, damping: 23, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'shake',
}

export function LessonsError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lessons-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -10, 10, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 399, damping: 23, mass: .9, delay: 0.11 }}>
      {showMark && <PlayCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
