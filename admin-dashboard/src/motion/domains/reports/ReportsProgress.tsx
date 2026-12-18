// ReportsProgress — تقدم التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsProgressPreset: MotionPreset = {
  id: 'reports-progress', domain: 'reports', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم التقارير', spring: { stiffness: 449, damping: 17, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'grow',
}

export function ReportsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 449, damping: 17, mass: .9, delay: 0.09 }}>
      {showMark && <ChartColumn aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
