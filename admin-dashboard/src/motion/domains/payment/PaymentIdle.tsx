// PaymentIdle — خمول حي الدفع: فودافون كاش وإنستاباي. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Banknote } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PaymentIdlePreset: MotionPreset = {
  id: 'payment-idle', domain: 'payment', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الدفع', spring: { stiffness: 237, damping: 25, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function PaymentIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="payment-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 237, damping: 25, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <Banknote aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
