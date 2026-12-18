// FormsIdle — خمول حي النماذج: إدخال البيانات والتحقق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { SquarePen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FormsIdlePreset: MotionPreset = {
  id: 'forms-idle', domain: 'forms', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي النماذج', spring: { stiffness: 200, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function FormsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="forms-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 200, damping: 20, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <SquarePen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
