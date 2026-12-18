// ProfileEnter — دخول الحساب: بيانات المستخدم والأمان. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleUserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ProfileEnterPreset: MotionPreset = {
  id: 'profile-enter', domain: 'profile', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الحساب', spring: { stiffness: 232, damping: 24, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'rise',
}

export function ProfileEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="profile-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 26, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 232, damping: 24, mass: .9, delay: 0.08 }}>
      {showMark && <CircleUserRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
