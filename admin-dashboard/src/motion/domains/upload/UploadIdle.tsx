// UploadIdle — خمول حي الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadIdlePreset: MotionPreset = {
  id: 'upload-idle', domain: 'upload', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الرفع', spring: { stiffness: 275, damping: 31, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function UploadIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 275, damping: 31, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 2.7 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
