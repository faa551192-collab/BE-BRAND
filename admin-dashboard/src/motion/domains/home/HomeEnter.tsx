// HomeEnter — دخول الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeEnterPreset: MotionPreset = {
  id: 'home-enter', domain: 'home', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الرئيسية', spring: { stiffness: 359, damping: 31, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'rise',
}

export function HomeEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 25, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 359, damping: 31, mass: .9, delay: 0.07 }}>
      {showMark && <Home aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
