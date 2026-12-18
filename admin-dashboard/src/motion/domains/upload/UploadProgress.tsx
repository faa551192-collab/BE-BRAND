// UploadProgress — تقدم الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadProgressPreset: MotionPreset = {
  id: 'upload-progress', domain: 'upload', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الرفع', spring: { stiffness: 214, damping: 26, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'grow',
}

export function UploadProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 214, damping: 26, mass: .9, delay: 0.10 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
