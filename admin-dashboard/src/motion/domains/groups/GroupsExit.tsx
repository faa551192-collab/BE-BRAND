// GroupsExit — خروج المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsExitPreset: MotionPreset = {
  id: 'groups-exit', domain: 'groups', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المجموعات', spring: { stiffness: 316, damping: 24, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'fall',
}

export function GroupsExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 10, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 316, damping: 24, mass: .9, delay: 0.08 }}>
      {showMark && <Users aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
