// IdentityEnter — دخول الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityEnterPreset: MotionPreset = {
  id: 'identity-enter', domain: 'identity', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الهوية', spring: { stiffness: 451, damping: 23, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'rise',
}

export function IdentityEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 11, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 451, damping: 23, mass: .9, delay: 0.03 }}>
      {showMark && <Palette aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
