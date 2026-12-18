// ErrorsError — خطأ الأخطاء: الفشل وإعادة المحاولة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ErrorsErrorPreset: MotionPreset = {
  id: 'errors-error', domain: 'errors', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الأخطاء', spring: { stiffness: 273, damping: 17, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'shake',
}

export function ErrorsError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="errors-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -7, 7, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 273, damping: 17, mass: .9, delay: 0.05 }}>
      {showMark && <TriangleAlert aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
