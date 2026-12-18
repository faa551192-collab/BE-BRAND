// ExamsPress — ضغطة الامتحانات: الأسئلة والنتائج. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { FilePenLine } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ExamsPressPreset: MotionPreset = {
  id: 'exams-press', domain: 'exams', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الامتحانات', spring: { stiffness: 458, damping: 26, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'press',
}

export function ExamsPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="exams-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 458, damping: 26, mass: .9, delay: 0.02 }}>
      {showMark && <FilePenLine aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
