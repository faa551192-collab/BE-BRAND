// PaymentEmpty — فاضي الدفع: فودافون كاش وإنستاباي. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Banknote } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PaymentEmptyPreset: MotionPreset = {
  id: 'payment-empty', domain: 'payment', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الدفع', spring: { stiffness: 344, damping: 28, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'float',
}

export function PaymentEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="payment-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 344, damping: 28, mass: .9, delay: 0.00, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <Banknote aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
