// FormsSuccess — نجاح النماذج: إدخال البيانات والتحقق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { SquarePen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FormsSuccessPreset: MotionPreset = {
  id: 'forms-success', domain: 'forms', moment: 'success', kind: 'pop',
  labelAr: 'نجاح النماذج', spring: { stiffness: 262, damping: 22, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pop',
}

export function FormsSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="forms-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -4 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 262, damping: 22, mass: .9, delay: 0.02 }}>
      {showMark && <SquarePen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
