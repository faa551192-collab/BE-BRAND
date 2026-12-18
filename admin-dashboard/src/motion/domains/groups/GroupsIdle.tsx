// GroupsIdle — خمول حي المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsIdlePreset: MotionPreset = {
  id: 'groups-idle', domain: 'groups', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي المجموعات', spring: { stiffness: 428, damping: 16, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function GroupsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 428, damping: 16, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 2.0 }}>
      {showMark && <Users aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
