// HomeworkPress — ضغطة الواجب: تسليم وتصحيح الواجب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeworkPressPreset: MotionPreset = {
  id: 'homework-press', domain: 'homework', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الواجب', spring: { stiffness: 441, damping: 21, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'press',
}

export function HomeworkPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="homework-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 441, damping: 21, mass: .9, delay: 0.01 }}>
      {showMark && <NotebookPen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
