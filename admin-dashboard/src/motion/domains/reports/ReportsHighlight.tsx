// ReportsHighlight — هايلايتر التقارير: تقارير الأداء والتصدير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ChartColumn } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ReportsHighlightPreset: MotionPreset = {
  id: 'reports-highlight', domain: 'reports', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر التقارير', spring: { stiffness: 361, damping: 25, mass: .9 },
  delay: 0.09, accent: '#1D6FF2', sound: 'sweep',
}

export function ReportsHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="reports-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 25 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 361, damping: 25, mass: .9, delay: 0.09 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: '#E3EEFE' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.17, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <ChartColumn aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
