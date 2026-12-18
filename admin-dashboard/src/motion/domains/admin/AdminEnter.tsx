// AdminEnter — دخول المشرف: الإشراف والصلاحيات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AdminEnterPreset: MotionPreset = {
  id: 'admin-enter', domain: 'admin', moment: 'enter', kind: 'rise',
  labelAr: 'دخول المشرف', spring: { stiffness: 287, damping: 23, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'rise',
}

export function AdminEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="admin-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 27, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 287, damping: 23, mass: .9, delay: 0.07 }}>
      {showMark && <ShieldCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
