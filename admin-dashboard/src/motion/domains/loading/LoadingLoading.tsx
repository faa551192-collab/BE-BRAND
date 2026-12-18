// LoadingLoading — تحميل التحميل: انتظار البيانات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LoadingLoadingPreset: MotionPreset = {
  id: 'loading-loading', domain: 'loading', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل التحميل', spring: { stiffness: 283, damping: 19, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function LoadingLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="loading-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 283, damping: 19, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 1.5 }}>
      {showMark && <LoaderCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
