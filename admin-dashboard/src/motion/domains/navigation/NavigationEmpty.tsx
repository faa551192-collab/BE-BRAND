// NavigationEmpty — فاضي التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationEmptyPreset: MotionPreset = {
  id: 'navigation-empty', domain: 'navigation', moment: 'empty', kind: 'float',
  labelAr: 'فاضي التنقل', spring: { stiffness: 264, damping: 28, mass: .9 },
  delay: 0.04, accent: '#1D6FF2', sound: 'float',
}

export function NavigationEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 264, damping: 28, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <Compass aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
