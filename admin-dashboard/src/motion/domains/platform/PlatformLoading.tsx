// PlatformLoading — تحميل المنصة: إدارة المنظمات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LayoutGrid } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PlatformLoadingPreset: MotionPreset = {
  id: 'platform-loading', domain: 'platform', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل المنصة', spring: { stiffness: 278, damping: 26, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function PlatformLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="platform-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 278, damping: 26, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 3.0 }}>
      {showMark && <LayoutGrid aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
