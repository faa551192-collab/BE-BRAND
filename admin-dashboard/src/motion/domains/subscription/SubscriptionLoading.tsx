// SubscriptionLoading — تحميل الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionLoadingPreset: MotionPreset = {
  id: 'subscription-loading', domain: 'subscription', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الاشتراك', spring: { stiffness: 423, damping: 31, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function SubscriptionLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 423, damping: 31, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 1.5 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
