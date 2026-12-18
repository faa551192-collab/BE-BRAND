// AdminIdle — خمول حي المشرف: الإشراف والصلاحيات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AdminIdlePreset: MotionPreset = {
  id: 'admin-idle', domain: 'admin', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي المشرف', spring: { stiffness: 220, damping: 16, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function AdminIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="admin-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 220, damping: 16, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <ShieldCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
