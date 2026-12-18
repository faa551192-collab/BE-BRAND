// NavigationProgress — تقدم التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationProgressPreset: MotionPreset = {
  id: 'navigation-progress', domain: 'navigation', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم التنقل', spring: { stiffness: 338, damping: 18, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'grow',
}

export function NavigationProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 338, damping: 18, mass: .9, delay: 0.10 }}>
      {showMark && <Compass aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
