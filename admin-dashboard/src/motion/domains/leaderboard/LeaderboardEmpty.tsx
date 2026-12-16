// LeaderboardEmpty — فاضي البطل: بطل الأسبوع والترتيب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LeaderboardEmptyPreset: MotionPreset = {
  id: 'leaderboard-empty', domain: 'leaderboard', moment: 'empty', kind: 'float',
  labelAr: 'فاضي البطل', spring: { stiffness: 323, damping: 31, mass: .9 },
  delay: 0.11, accent: '#1D6FF2', sound: 'float',
}

export function LeaderboardEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="leaderboard-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 13 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 323, damping: 31, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 1.5 }}>
      {showMark && <Trophy aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
