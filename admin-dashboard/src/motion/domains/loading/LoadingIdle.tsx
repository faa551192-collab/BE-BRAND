// LoadingIdle — خمول حي التحميل: انتظار البيانات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LoadingIdlePreset: MotionPreset = {
  id: 'loading-idle', domain: 'loading', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي التحميل', spring: { stiffness: 330, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function LoadingIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="loading-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 330, damping: 30, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <LoaderCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
