// PlatformEmpty — فاضي المنصة: إدارة المنظمات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LayoutGrid } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PlatformEmptyPreset: MotionPreset = {
  id: 'platform-empty', domain: 'platform', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المنصة', spring: { stiffness: 270, damping: 30, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'float',
}

export function PlatformEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="platform-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 270, damping: 30, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <LayoutGrid aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
