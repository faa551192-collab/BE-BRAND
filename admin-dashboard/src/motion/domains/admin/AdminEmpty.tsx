// AdminEmpty — فاضي المشرف: الإشراف والصلاحيات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AdminEmptyPreset: MotionPreset = {
  id: 'admin-empty', domain: 'admin', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المشرف', spring: { stiffness: 320, damping: 28, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'float',
}

export function AdminEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="admin-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 22 }}
      animate={{ opacity: 1, y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 320, damping: 28, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <ShieldCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
