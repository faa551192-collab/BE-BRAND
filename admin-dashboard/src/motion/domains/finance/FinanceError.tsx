// FinanceError — خطأ المالية: التحصيل والفواتير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FinanceErrorPreset: MotionPreset = {
  id: 'finance-error', domain: 'finance', moment: 'error', kind: 'shake',
  labelAr: 'خطأ المالية', spring: { stiffness: 222, damping: 22, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'shake',
}

export function FinanceError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="finance-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -6, 6, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 222, damping: 22, mass: .9, delay: 0.02 }}>
      {showMark && <Wallet aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
