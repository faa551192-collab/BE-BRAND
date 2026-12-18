// SubscriptionError — خطأ الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionErrorPreset: MotionPreset = {
  id: 'subscription-error', domain: 'subscription', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الاشتراك', spring: { stiffness: 274, damping: 30, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'shake',
}

export function SubscriptionError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -5, 5, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 274, damping: 30, mass: .9, delay: 0.10 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
