// FinanceIdle — خمول حي المالية: التحصيل والفواتير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FinanceIdlePreset: MotionPreset = {
  id: 'finance-idle', domain: 'finance', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي المالية', spring: { stiffness: 224, damping: 28, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function FinanceIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="finance-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 224, damping: 28, mass: .9, delay: 0.00, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <Wallet aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
