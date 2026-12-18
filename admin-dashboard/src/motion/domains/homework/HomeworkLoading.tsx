// HomeworkLoading — تحميل الواجب: تسليم وتصحيح الواجب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeworkLoadingPreset: MotionPreset = {
  id: 'homework-loading', domain: 'homework', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الواجب', spring: { stiffness: 370, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function HomeworkLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="homework-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 370, damping: 18, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <NotebookPen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
