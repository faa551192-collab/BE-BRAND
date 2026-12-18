// HomeExit — خروج الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeExitPreset: MotionPreset = {
  id: 'home-exit', domain: 'home', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الرئيسية', spring: { stiffness: 299, damping: 19, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'fall',
}

export function HomeExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 17, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 299, damping: 19, mass: .9, delay: 0.11 }}>
      {showMark && <Home aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
