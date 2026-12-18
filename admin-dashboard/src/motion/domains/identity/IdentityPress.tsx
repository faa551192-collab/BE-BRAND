// IdentityPress — ضغطة الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityPressPreset: MotionPreset = {
  id: 'identity-press', domain: 'identity', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الهوية', spring: { stiffness: 202, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'press',
}

export function IdentityPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 202, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <Palette aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
