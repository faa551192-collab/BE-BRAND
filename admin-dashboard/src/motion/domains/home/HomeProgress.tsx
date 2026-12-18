// HomeProgress — تقدم الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeProgressPreset: MotionPreset = {
  id: 'home-progress', domain: 'home', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الرئيسية', spring: { stiffness: 397, damping: 21, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'grow',
}

export function HomeProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 397, damping: 21, mass: .9, delay: 0.01 }}>
      {showMark && <Home aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
