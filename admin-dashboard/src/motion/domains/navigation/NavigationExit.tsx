// NavigationExit — خروج التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationExitPreset: MotionPreset = {
  id: 'navigation-exit', domain: 'navigation', moment: 'exit', kind: 'fall',
  labelAr: 'خروج التنقل', spring: { stiffness: 447, damping: 27, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'fall',
}

export function NavigationExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 21, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 447, damping: 27, mass: .9, delay: 0.11 }}>
      {showMark && <Compass aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
