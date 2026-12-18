// IdentityEmpty — فاضي الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityEmptyPreset: MotionPreset = {
  id: 'identity-empty', domain: 'identity', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الهوية', spring: { stiffness: 310, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'float',
}

export function IdentityEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 310, damping: 30, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <Palette aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
