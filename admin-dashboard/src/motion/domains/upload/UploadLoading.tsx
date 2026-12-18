// UploadLoading — تحميل الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadLoadingPreset: MotionPreset = {
  id: 'upload-loading', domain: 'upload', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الرفع', spring: { stiffness: 342, damping: 30, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function UploadLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 342, damping: 30, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 1.4 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
