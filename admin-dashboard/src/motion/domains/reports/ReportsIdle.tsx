// ReportsIdle — خمول حي التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsIdlePreset: MotionPreset = {
  id: 'reports-idle', domain: 'reports', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي التقارير', spring: { stiffness: 399, damping: 31, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function ReportsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 399, damping: 31, mass: .9, delay: 0.11, repeat: Infinity, repeatDelay: 3.1 }}>
      {showMark && <ChartColumn aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
