// FinancePress — ضغطة المالية: التحصيل والفواتير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const FinancePressPreset: MotionPreset = {
  id: 'finance-press', domain: 'finance', moment: 'press', kind: 'press',
  labelAr: 'ضغطة المالية', spring: { stiffness: 395, damping: 23, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'press',
}

export function FinancePress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="finance-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 395, damping: 23, mass: .9, delay: 0.07 }}>
      {showMark && <Wallet aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
