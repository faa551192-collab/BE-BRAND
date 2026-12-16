// UploadError — خطأ الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadErrorPreset: MotionPreset = {
  id: 'upload-error', domain: 'upload', moment: 'error', kind: 'shake',
  labelAr: 'خطأ الرفع', spring: { stiffness: 438, damping: 18, mass: .9 },
  delay: 0.10, accent: '#1D6FF2', sound: 'shake',
}

export function UploadError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -13, 13, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 438, damping: 18, mass: .9, delay: 0.10 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
