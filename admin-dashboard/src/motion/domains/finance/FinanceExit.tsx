// FinanceExit — خروج المالية: التحصيل والفواتير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FinanceExitPreset: MotionPreset = {
  id: 'finance-exit', domain: 'finance', moment: 'exit', kind: 'fall',
  labelAr: 'خروج المالية', spring: { stiffness: 277, damping: 21, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'fall',
}

export function FinanceExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="finance-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 21, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 277, damping: 21, mass: .9, delay: 0.01 }}>
      {showMark && <Wallet aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
