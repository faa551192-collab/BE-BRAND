// PaymentSuccess — نجاح الدفع: فودافون كاش وإنستاباي. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Banknote } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PaymentSuccessPreset: MotionPreset = {
  id: 'payment-success', domain: 'payment', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الدفع', spring: { stiffness: 350, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pop',
}

export function PaymentSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="payment-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -8 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 350, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <Banknote aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
