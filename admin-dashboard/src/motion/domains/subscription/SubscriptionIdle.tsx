// SubscriptionIdle — خمول حي الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionIdlePreset: MotionPreset = {
  id: 'subscription-idle', domain: 'subscription', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الاشتراك', spring: { stiffness: 306, damping: 22, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function SubscriptionIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 306, damping: 22, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 1.8 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
