// SearchError — خطأ البحث: البحث العام والفلترة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Search } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SearchErrorPreset: MotionPreset = {
  id: 'search-error', domain: 'search', moment: 'error', kind: 'shake',
  labelAr: 'خطأ البحث', spring: { stiffness: 334, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'shake',
}

export function SearchError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="search-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -7, 7, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 334, damping: 18, mass: .9, delay: 0.06 }}>
      {showMark && <Search aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
