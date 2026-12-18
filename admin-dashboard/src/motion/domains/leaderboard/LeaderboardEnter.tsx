// LeaderboardEnter — دخول البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardEnterPreset: MotionPreset = {
  id: 'leaderboard-enter', domain: 'leaderboard', moment: 'enter', kind: 'rise',
  labelAr: 'دخول البطل', spring: { stiffness: 321, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'rise',
}

export function LeaderboardEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 21, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 321, damping: 21, mass: .9, delay: 0.09 }}>
      {showMark && <Trophy aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
