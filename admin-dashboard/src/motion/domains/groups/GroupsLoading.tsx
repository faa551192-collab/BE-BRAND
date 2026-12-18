// GroupsLoading — تحميل المجموعات: المجموعات والمواعيد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const GroupsLoadingPreset: MotionPreset = {
  id: 'groups-loading', domain: 'groups', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل المجموعات', spring: { stiffness: 321, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function GroupsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="groups-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 321, damping: 21, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 1.3 }}>
      {showMark && <Users aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
