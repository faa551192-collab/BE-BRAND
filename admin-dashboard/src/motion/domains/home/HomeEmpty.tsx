// HomeEmpty — فاضي الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeEmptyPreset: MotionPreset = {
  id: 'home-empty', domain: 'home', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الرئيسية', spring: { stiffness: 381, damping: 17, mass: .9 },
  delay: 0.01, accent: '#1D6FF2', sound: 'float',
}

export function HomeEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 25 }}
      animate={{ opacity: 1, y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 381, damping: 17, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 1.3 }}>
      {showMark && <Home aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
