// LoadingProgress — تقدم التحميل: انتظار البيانات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LoadingProgressPreset: MotionPreset = {
  id: 'loading-progress', domain: 'loading', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم التحميل', spring: { stiffness: 204, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'grow',
}

export function LoadingProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="loading-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 204, damping: 20, mass: .9, delay: 0.08 }}>
      {showMark && <LoaderCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
