// LeaderboardProgress — تقدم البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardProgressPreset: MotionPreset = {
  id: 'leaderboard-progress', domain: 'leaderboard', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم البطل', spring: { stiffness: 246, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'grow',
}

export function LeaderboardProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 246, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <Trophy aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
