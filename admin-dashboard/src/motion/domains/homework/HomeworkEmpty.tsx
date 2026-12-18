// HomeworkEmpty — فاضي الواجب: تسليم وتصحيح الواجب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeworkEmptyPreset: MotionPreset = {
  id: 'homework-empty', domain: 'homework', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الواجب', spring: { stiffness: 400, damping: 28, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'float',
}

export function HomeworkEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="homework-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 400, damping: 28, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <NotebookPen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
