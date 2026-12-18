// ErrorsEmpty — فاضي الأخطاء: الفشل وإعادة المحاولة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ErrorsEmptyPreset: MotionPreset = {
  id: 'errors-empty', domain: 'errors', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الأخطاء', spring: { stiffness: 434, damping: 26, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'float',
}

export function ErrorsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="errors-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 434, damping: 26, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <TriangleAlert aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
