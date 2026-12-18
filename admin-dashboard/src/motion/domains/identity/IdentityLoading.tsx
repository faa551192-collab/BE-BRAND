// IdentityLoading — تحميل الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityLoadingPreset: MotionPreset = {
  id: 'identity-loading', domain: 'identity', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الهوية', spring: { stiffness: 350, damping: 30, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function IdentityLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 350, damping: 30, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <Palette aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
