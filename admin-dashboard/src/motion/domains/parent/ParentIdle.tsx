// ParentIdle — خمول حي ولي الأمر: متابعة الأبناء. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HeartHandshake } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ParentIdlePreset: MotionPreset = {
  id: 'parent-idle', domain: 'parent', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي ولي الأمر', spring: { stiffness: 359, damping: 27, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function ParentIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="parent-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 359, damping: 27, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 3.1 }}>
      {showMark && <HeartHandshake aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
