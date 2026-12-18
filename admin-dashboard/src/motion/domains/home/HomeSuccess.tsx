// HomeSuccess — نجاح الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeSuccessPreset: MotionPreset = {
  id: 'home-success', domain: 'home', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الرئيسية', spring: { stiffness: 333, damping: 17, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'pop',
}

export function HomeSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -8 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 333, damping: 17, mass: .9, delay: 0.09 }}>
      {showMark && <Home aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
