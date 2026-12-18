// GroupsEnter — دخول المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsEnterPreset: MotionPreset = {
  id: 'groups-enter', domain: 'groups', moment: 'enter', kind: 'rise',
  labelAr: 'دخول المجموعات', spring: { stiffness: 259, damping: 31, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'rise',
}

export function GroupsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 21, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 259, damping: 31, mass: .9, delay: 0.03 }}>
      {showMark && <Users aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
