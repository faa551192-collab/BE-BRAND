// SubscriptionEmpty — فاضي الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionEmptyPreset: MotionPreset = {
  id: 'subscription-empty', domain: 'subscription', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الاشتراك', spring: { stiffness: 425, damping: 17, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'float',
}

export function SubscriptionEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 21 }}
      animate={{ opacity: 1, y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 425, damping: 17, mass: .9, delay: 0.05, repeat: Infinity, repeatDelay: 1.7 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
