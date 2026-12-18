// HomeworkError — خطأ الواجب: تسليم وتصحيح الواجب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeworkErrorPreset: MotionPreset = {
  id: 'homework-error', domain: 'homework', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الواجب', spring: { stiffness: 218, damping: 18, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'shake',
}

export function HomeworkError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="homework-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -10, 10, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 218, damping: 18, mass: .9, delay: 0.10 }}>
      {showMark && <NotebookPen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
