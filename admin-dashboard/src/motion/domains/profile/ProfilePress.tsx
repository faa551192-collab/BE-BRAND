// ProfilePress — ضغطة الحساب: بيانات المستخدم والأمان. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { CircleUserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ProfilePressPreset: MotionPreset = {
  id: 'profile-press', domain: 'profile', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الحساب', spring: { stiffness: 282, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'press',
}

export function ProfilePress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="profile-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 282, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <CircleUserRound aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
