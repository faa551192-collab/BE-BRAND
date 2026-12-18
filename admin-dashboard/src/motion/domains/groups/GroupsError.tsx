// GroupsError — خطأ المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsErrorPreset: MotionPreset = {
  id: 'groups-error', domain: 'groups', moment: 'error', kind: 'shake',
  labelAr: 'خطأ المجموعات', spring: { stiffness: 364, damping: 16, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'shake',
}

export function GroupsError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -14, 14, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 364, damping: 16, mass: .9, delay: 0.00 }}>
      {showMark && <Users aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
