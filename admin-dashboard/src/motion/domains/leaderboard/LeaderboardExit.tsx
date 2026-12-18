// LeaderboardExit — خروج البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardExitPreset: MotionPreset = {
  id: 'leaderboard-exit', domain: 'leaderboard', moment: 'exit', kind: 'fall',
  labelAr: 'خروج البطل', spring: { stiffness: 259, damping: 31, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'fall',
}

export function LeaderboardExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 25, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 259, damping: 31, mass: .9, delay: 0.11 }}>
      {showMark && <Trophy aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
