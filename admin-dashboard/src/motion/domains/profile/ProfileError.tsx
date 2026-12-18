// ProfileError — خطأ الحساب: بيانات المستخدم والأمان. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleUserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ProfileErrorPreset: MotionPreset = {
  id: 'profile-error', domain: 'profile', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الحساب', spring: { stiffness: 373, damping: 17, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'shake',
}

export function ProfileError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="profile-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -7, 7, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 373, damping: 17, mass: .9, delay: 0.01 }}>
      {showMark && <CircleUserRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
