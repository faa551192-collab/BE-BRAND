// ProfileEmpty — فاضي الحساب: بيانات المستخدم والأمان. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { CircleUserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ProfileEmptyPreset: MotionPreset = {
  id: 'profile-empty', domain: 'profile', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الحساب', spring: { stiffness: 359, damping: 27, mass: .9 },
  delay: 0.11, accent: '#1D6FF2', sound: 'float',
}

export function ProfileEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="profile-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 23 }}
      animate={{ opacity: 1, y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 359, damping: 27, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 3.1 }}>
      {showMark && <CircleUserRound aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
