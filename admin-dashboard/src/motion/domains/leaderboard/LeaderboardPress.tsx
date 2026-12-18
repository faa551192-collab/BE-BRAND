// LeaderboardPress — ضغطة البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardPressPreset: MotionPreset = {
  id: 'leaderboard-press', domain: 'leaderboard', moment: 'press', kind: 'press',
  labelAr: 'ضغطة البطل', spring: { stiffness: 289, damping: 21, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'press',
}

export function LeaderboardPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 289, damping: 21, mass: .9, delay: 0.05 }}>
      {showMark && <Trophy aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
