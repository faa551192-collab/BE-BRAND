// UploadSuccess — نجاح الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadSuccessPreset: MotionPreset = {
  id: 'upload-success', domain: 'upload', moment: 'success', kind: 'pop',
  labelAr: 'نجاح الرفع', spring: { stiffness: 348, damping: 20, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'pop',
}

export function UploadSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -7 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 348, damping: 20, mass: .9, delay: 0.00 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
