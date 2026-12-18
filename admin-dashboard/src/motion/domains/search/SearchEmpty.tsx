// SearchEmpty — فاضي البحث: البحث العام والفلترة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Search } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SearchEmptyPreset: MotionPreset = {
  id: 'search-empty', domain: 'search', moment: 'empty', kind: 'float',
  labelAr: 'فاضي البحث', spring: { stiffness: 434, damping: 22, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'float',
}

export function SearchEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="search-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 434, damping: 22, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <Search aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
