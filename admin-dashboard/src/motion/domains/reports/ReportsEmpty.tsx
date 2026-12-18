// ReportsEmpty — فاضي التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsEmptyPreset: MotionPreset = {
  id: 'reports-empty', domain: 'reports', moment: 'empty', kind: 'float',
  labelAr: 'فاضي التقارير', spring: { stiffness: 309, damping: 17, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'float',
}

export function ReportsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 19 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 309, damping: 17, mass: .9, delay: 0.09, repeat: Infinity, repeatDelay: 2.1 }}>
      {showMark && <ChartColumn aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
