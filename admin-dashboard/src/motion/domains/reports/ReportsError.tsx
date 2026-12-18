// ReportsError — خطأ التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsErrorPreset: MotionPreset = {
  id: 'reports-error', domain: 'reports', moment: 'error', kind: 'shake',
  labelAr: 'خطأ التقارير', spring: { stiffness: 304, damping: 20, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'shake',
}

export function ReportsError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -9, 9, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 304, damping: 20, mass: .9, delay: 0.04 }}>
      {showMark && <ChartColumn aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
