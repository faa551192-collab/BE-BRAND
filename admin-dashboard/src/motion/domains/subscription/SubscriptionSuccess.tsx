// SubscriptionSuccess — نجاح الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionSuccessPreset: MotionPreset = {
  id: 'subscription-success', domain: 'subscription', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الاشتراك', spring: { stiffness: 380, damping: 24, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'pop',
}

export function SubscriptionSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -2 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 380, damping: 24, mass: .9, delay: 0.08 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
