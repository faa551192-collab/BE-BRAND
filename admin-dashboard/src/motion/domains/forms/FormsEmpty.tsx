// FormsEmpty — فاضي النماذج: إدخال البيانات والتحقق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { SquarePen } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FormsEmptyPreset: MotionPreset = {
  id: 'forms-empty', domain: 'forms', moment: 'empty', kind: 'float',
  labelAr: 'فاضي النماذج', spring: { stiffness: 439, damping: 27, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'float',
}

export function FormsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="forms-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 11 }}
      animate={{ opacity: 1, y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 439, damping: 27, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 3.1 }}>
      {showMark && <SquarePen aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
