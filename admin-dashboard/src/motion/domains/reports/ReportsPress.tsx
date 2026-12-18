// ReportsPress — ضغطة التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsPressPreset: MotionPreset = {
  id: 'reports-press', domain: 'reports', moment: 'press', kind: 'press',
  labelAr: 'ضغطة التقارير', spring: { stiffness: 388, damping: 16, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'press',
}

export function ReportsPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 388, damping: 16, mass: .9, delay: 0.00 }}>
      {showMark && <ChartColumn aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
