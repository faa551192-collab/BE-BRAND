// AdminSuccess — نجاح المشرف: الإشراف والصلاحيات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AdminSuccessPreset: MotionPreset = {
  id: 'admin-success', domain: 'admin', moment: 'success', kind: 'pop',
  labelAr: 'نجاح المشرف', spring: { stiffness: 294, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pop',
}

export function AdminSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="admin-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -3 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 294, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <ShieldCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
