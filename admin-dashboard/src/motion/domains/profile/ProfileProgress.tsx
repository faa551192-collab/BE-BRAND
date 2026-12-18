// ProfileProgress — تقدم الحساب: بيانات المستخدم والأمان. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleUserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ProfileProgressPreset: MotionPreset = {
  id: 'profile-progress', domain: 'profile', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الحساب', spring: { stiffness: 455, damping: 23, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'grow',
}

export function ProfileProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="profile-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 455, damping: 23, mass: .9, delay: 0.11 }}>
      {showMark && <CircleUserRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
