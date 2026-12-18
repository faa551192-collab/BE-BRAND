// LoadingError — خطأ التحميل: انتظار البيانات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LoadingErrorPreset: MotionPreset = {
  id: 'loading-error', domain: 'loading', moment: 'error', kind: 'shake',
  labelAr: 'خطأ التحميل', spring: { stiffness: 370, damping: 22, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'shake',
}

export function LoadingError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="loading-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -12, 12, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 370, damping: 22, mass: .9, delay: 0.02 }}>
      {showMark && <LoaderCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
