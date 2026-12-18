// UploadEnter — دخول الرفع: رفع الملفات والصور. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { UploadCloud } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const UploadEnterPreset: MotionPreset = {
  id: 'upload-enter', domain: 'upload', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الرفع', spring: { stiffness: 295, damping: 27, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'rise',
}

export function UploadEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="upload-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 19, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 295, damping: 27, mass: .9, delay: 0.07 }}>
      {showMark && <UploadCloud aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
