// ErrorsEnter — دخول الأخطاء: الفشل وإعادة المحاولة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ErrorsEnterPreset: MotionPreset = {
  id: 'errors-enter', domain: 'errors', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الأخطاء', spring: { stiffness: 358, damping: 26, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'rise',
}

export function ErrorsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="errors-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 16, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 358, damping: 26, mass: .9, delay: 0.10 }}>
      {showMark && <TriangleAlert aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
