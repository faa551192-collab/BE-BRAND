// LoadingEmpty — فاضي التحميل: انتظار البيانات. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const LoadingEmptyPreset: MotionPreset = {
  id: 'loading-empty', domain: 'loading', moment: 'empty', kind: 'float',
  labelAr: 'فاضي التحميل', spring: { stiffness: 313, damping: 17, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'float',
}

export function LoadingEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="loading-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 31 }}
      animate={{ opacity: 1, y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 313, damping: 17, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.5 }}>
      {showMark && <LoaderCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
