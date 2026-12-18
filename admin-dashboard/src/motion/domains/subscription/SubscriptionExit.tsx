// SubscriptionExit — خروج الاشتراك: باقات المنصة والتجديد. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SubscriptionExitPreset: MotionPreset = {
  id: 'subscription-exit', domain: 'subscription', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الاشتراك', spring: { stiffness: 318, damping: 22, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'fall',
}

export function SubscriptionExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="subscription-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 30, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 318, damping: 22, mass: .9, delay: 0.02 }}>
      {showMark && <Crown aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
