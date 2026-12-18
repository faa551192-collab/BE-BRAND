// PlatformExit — خروج المنصة: إدارة المنظمات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LayoutGrid } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PlatformExitPreset: MotionPreset = {
  id: 'platform-exit', domain: 'platform', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المنصة', spring: { stiffness: 223, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'fall',
}

export function PlatformExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="platform-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 25, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 223, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <LayoutGrid aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
