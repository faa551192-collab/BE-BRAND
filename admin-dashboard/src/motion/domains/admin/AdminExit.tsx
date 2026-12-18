// AdminExit — خروج المشرف: الإشراف والصلاحيات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AdminExitPreset: MotionPreset = {
  id: 'admin-exit', domain: 'admin', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المشرف', spring: { stiffness: 347, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'fall',
}

export function AdminExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="admin-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 11, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 347, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <ShieldCheck aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
