// NavigationSuccess — نجاح التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationSuccessPreset: MotionPreset = {
  id: 'navigation-success', domain: 'navigation', moment: 'success', kind: 'pop',
  labelAr: 'نجاح التنقل', spring: { stiffness: 331, damping: 23, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pop',
}

export function NavigationSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -8 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 331, damping: 23, mass: .9, delay: 0.03 }}>
      {showMark && <Compass aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
