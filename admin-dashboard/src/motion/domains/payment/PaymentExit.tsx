// PaymentExit — خروج الدفع: فودافون كاش وإنستاباي. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Banknote } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PaymentExitPreset: MotionPreset = {
  id: 'payment-exit', domain: 'payment', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الدفع', spring: { stiffness: 375, damping: 19, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'fall',
}

export function PaymentExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="payment-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 19, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 375, damping: 19, mass: .9, delay: 0.11 }}>
      {showMark && <Banknote aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
