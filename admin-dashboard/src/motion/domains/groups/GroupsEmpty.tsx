// GroupsEmpty — فاضي المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsEmptyPreset: MotionPreset = {
  id: 'groups-empty', domain: 'groups', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المجموعات', spring: { stiffness: 220, damping: 28, mass: .9 },
  delay: 0.04, accent: '#1D6FF2', sound: 'float',
}

export function GroupsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 220, damping: 28, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <Users aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
