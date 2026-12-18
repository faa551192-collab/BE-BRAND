// FinanceEmpty — فاضي المالية: التحصيل والفواتير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FinanceEmptyPreset: MotionPreset = {
  id: 'finance-empty', domain: 'finance', moment: 'empty', kind: 'float',
  labelAr: 'فاضي المالية', spring: { stiffness: 244, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'float',
}

export function FinanceEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="finance-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 244, damping: 20, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <Wallet aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
