// ErrorsExit — خروج الأخطاء: الفشل وإعادة المحاولة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ErrorsExitPreset: MotionPreset = {
  id: 'errors-exit', domain: 'errors', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الأخطاء', spring: { stiffness: 289, damping: 29, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'fall',
}

export function ErrorsExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="errors-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 29, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 289, damping: 29, mass: .9, delay: 0.01 }}>
      {showMark && <TriangleAlert aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
