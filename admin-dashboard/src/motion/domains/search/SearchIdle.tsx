// SearchIdle — خمول حي البحث: البحث العام والفلترة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Search } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SearchIdlePreset: MotionPreset = {
  id: 'search-idle', domain: 'search', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي البحث', spring: { stiffness: 387, damping: 31, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function SearchIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="search-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 387, damping: 31, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 1.9 }}>
      {showMark && <Search aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
