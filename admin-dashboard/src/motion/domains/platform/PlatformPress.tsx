// PlatformPress — ضغطة المنصة: إدارة المنظمات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LayoutGrid } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PlatformPressPreset: MotionPreset = {
  id: 'platform-press', domain: 'platform', moment: 'press', kind: 'press',
  labelAr: 'ضغطة المنصة', spring: { stiffness: 284, damping: 24, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'press',
}

export function PlatformPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="platform-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 284, damping: 24, mass: .9, delay: 0.08 }}>
      {showMark && <LayoutGrid aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
