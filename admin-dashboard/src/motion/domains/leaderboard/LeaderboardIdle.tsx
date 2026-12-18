// LeaderboardIdle — خمول حي البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardIdlePreset: MotionPreset = {
  id: 'leaderboard-idle', domain: 'leaderboard', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي البطل', spring: { stiffness: 298, damping: 26, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function LeaderboardIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 298, damping: 26, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 3.0 }}>
      {showMark && <Trophy aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
