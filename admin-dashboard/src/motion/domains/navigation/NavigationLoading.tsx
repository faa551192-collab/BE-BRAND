// NavigationLoading — تحميل التنقل: الدوك والدرج والتبويبات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Compass } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NavigationLoadingPreset: MotionPreset = {
  id: 'navigation-loading', domain: 'navigation', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل التنقل', spring: { stiffness: 453, damping: 17, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function NavigationLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="navigation-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 453, damping: 17, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.5 }}>
      {showMark && <Compass aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
