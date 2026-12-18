// NavigationIdle — خمول حي التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationIdlePreset: MotionPreset = {
  id: 'navigation-idle', domain: 'navigation', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي التنقل', spring: { stiffness: 365, damping: 29, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function NavigationIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 365, damping: 29, mass: .9, delay: 0.05, repeat: Infinity, repeatDelay: 1.7 }}>
      {showMark && <Compass aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
