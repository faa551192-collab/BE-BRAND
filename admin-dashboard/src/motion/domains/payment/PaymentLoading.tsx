// PaymentLoading — تحميل الدفع: فودافون كاش وإنستاباي. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Banknote } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const PaymentLoadingPreset: MotionPreset = {
  id: 'payment-loading', domain: 'payment', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الدفع', spring: { stiffness: 312, damping: 24, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function PaymentLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="payment-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 312, damping: 24, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 2.4 }}>
      {showMark && <Banknote aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
