// FormsEnter — دخول النماذج: إدخال البيانات والتحقق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { SquarePen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FormsEnterPreset: MotionPreset = {
  id: 'forms-enter', domain: 'forms', moment: 'enter', kind: 'rise',
  labelAr: 'دخول النماذج', spring: { stiffness: 230, damping: 30, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'rise',
}

export function FormsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="forms-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 24, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 230, damping: 30, mass: .9, delay: 0.06 }}>
      {showMark && <SquarePen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
