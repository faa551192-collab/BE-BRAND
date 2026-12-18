// HomeLoading — تحميل الرئيسية: بداية اليوم ونظرة المالك. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Home } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const HomeLoadingPreset: MotionPreset = {
  id: 'home-loading', domain: 'home', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الرئيسية', spring: { stiffness: 274, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function HomeLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="home-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 274, damping: 18, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <Home aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
