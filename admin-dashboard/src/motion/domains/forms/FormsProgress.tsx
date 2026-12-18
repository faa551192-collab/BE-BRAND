// FormsProgress — تقدم النماذج: إدخال البيانات والتحقق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { SquarePen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FormsProgressPreset: MotionPreset = {
  id: 'forms-progress', domain: 'forms', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم النماذج', spring: { stiffness: 330, damping: 26, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'grow',
}

export function FormsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="forms-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 330, damping: 26, mass: .9, delay: 0.02 }}>
      {showMark && <SquarePen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
